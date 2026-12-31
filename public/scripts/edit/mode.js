// ============================================================================
// EDIT MODE — edit a portfolio right on its pages. Your own portfolio and
// preview pages get an Edit button in their top row. Edit mode is a page of its own (<page>/edit):
// entering it adds a history entry, so Back (or Done) leaves it, and links
// inside the portfolio stay in it. Text is typed in place; projects, posts and
// custom pages are edited on their own pages; site settings have their own
// page (/settings). There are no editing panels. Drafts stay in this browser
// and can be saved to your account to continue on another device.
// ============================================================================

import { h, svgIcon, toast, downloadFile, showWorking, nextPaint } from "../utils.js";
import { ICONS } from "../icons.js";
import { BASE_PATH, parsePath, navigate, isEditUrl, editPath } from "../router.js";
import { setPath, prune, getPath, validateField } from "../editor-core.js";
import { rbButton, rbGroup, rbMenu, remember } from "./ribbon.js";
import { createTextEditor } from "./text-editor.js";
import { showShortcuts as showKeys, shortcutFor, singleKeysOn, inText, tip } from "./shortcuts.js";
import { SECTIONS, BASICS_FIELDS, LOCATION_FIELDS, templateResume, blankScaffold } from "../template.js";
import { session, storage, myPortfolioPath } from "../storage.js";
import { exportFile } from "../resume-file.js";
import { onRequestOf, contactValues, CONTACT_NAMES } from "../contact.js";
import { getGoogleToken, renewGoogleToken, googleSessionExpired, googleHome } from "../google.js";
import { dropdown, openAccountSettings } from "../account.js";
import { normalizeConfig, AI_ENABLED } from "../config.js";
import { repoHideKey } from "../merge.js";
import { getResumeFilename } from "../data.js";
import { seriesSlug } from "../posts.js";
import { buildSlider, lookupEmbed } from "../components.js";
import { editPopover, closePopover } from "./popover.js";
import { openResumeEditor, closeResumeEditor, resumeEditorOpen } from "./resume-editor.js";
import { mountSiteWindow } from "./site-window.js";
import { createPageTools } from "./page-tools.js";

/** {base}/resume/edit: the resume editor, over the resume page, in edit mode. */
const onResumeRoute = () => {
  const sub = parsePath().sub;
  return sub?.name === "resume" && !!sub.edit;
};
let resumeFromPage = false; // opened from the portfolio's edit page, so closing goes Back there
function syncResumeEditor() {
  if (onResumeRoute() && !resumeEditorOpen()) {
    openResumeEditor({
      onPublish: () => publish(),
      onSaveDraft: () => saveDraftKey(),
      onExit: () => closeEditing(),
      // closing leaves the resume altogether: back to the portfolio, still editing
      onClose: () => {
        if (resumeFromPage) history.back();
        else navigate(`${api.state.base}/edit`, { replace: true });
        resumeFromPage = false;
      },
    });
  } else if (!onResumeRoute() && resumeEditorOpen()) {
    resumeFromPage = false;
    closeResumeEditor();
  }
}
/** The resume viewer offers Edit on your own resume. */
export function editResume() {
  // from the viewer: the editor takes its place, and closing it goes to the portfolio
  resumeFromPage = false;
  navigate(`${api.state.base}/resume/edit`, { replace: true });
}
async function goToResumeEditor() {
  const from = location.href;
  await showWorking(nextPaint(), 0); // the press shows before the window is built
  if (location.href !== from || !editing) return;
  resumeFromPage = true;
  navigate(`${api.state.base}/resume/edit`);
}
import { canEditReadme, openReadmeEditor, resumeReadmeEdit } from "./readme.js";
import { editInPlace, focusLater, keepTyped } from "./inline.js";
import { editPostOnPage } from "./post-page.js";
import { openOverlay } from "./settings-ui.js";
import { photoEditor, imageItems, imageMenu, stripInput, fieldStrip, editIcon, inlineDates, chipList } from "./direct.js";
import {
  ed, hooks, ago, begin, changed, undo, redo, save, saveDraft, readDraft, bindControls,
  renderPanel, focusSetting, loadPosts, openSignIn, showChanges,
  choiceDialog, fetchOwnResume, beforeUnload, setCfg, setOnRequest,
  cfgRoot, liveStorage,
} from "./core.js";

const EMBEDDED = typeof window !== "undefined" && window.self !== window.top;

let api = null; // { state, rerender(resume), setPublished(resume) } from app.js
let editing = false;
let entering = false; // enterEdit is awaiting GitHub / the draft dialog
let opening = null; // what the editor opens with, asked for ahead (see prepare)
let tools = null; // Home's section and entry tools (page-tools.js)
let ui = null; // the portfolio window: title bar, ribbon, pages, status bar (site-window.js)
let rerenderTimer = null;

const SPEC = Object.fromEntries(SECTIONS.map((s) => [s.key, s]));
const noun = (key) => SPEC[key]?.noun || "item";
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const cfg = () => normalizeConfig(ed.resume?.meta || {}).config;

// ============================================================================
// SETUP (called once by editing.js, when the editor is first needed)
// ============================================================================

export function setupEditing(appApi) {
  api = appApi;
  hooks.onChange = scheduleRerender;
  hooks.onSaved = onPublished;
  addEventListener("keydown", onKeydown);
  addEventListener("beforeunload", beforeUnload);
  // phones close a background tab without a word: what's being typed is kept first
  addEventListener("pagehide", keepTyped);
  document.addEventListener("visibilitychange", () => document.hidden && keepTyped());
  addEventListener("mz-write", () => (opening = null)); // anything saved: what was asked ahead may be old
  // Straight to your own edit page: ask while the portfolio itself is still loading
  const { view, id } = parsePath();
  if (view === "portfolio" && isEditUrl() && ["gh", "gd"].some((type) => storage()?.owns({ type, id }))) prepare();
}

const OPENING_LASTS = 2 * 60 * 1000;

/**
 * Asks for your published resume and saved draft before Edit is pressed, so it
 * opens at once. Used one time, and only while recent; publishing checks for
 * changes made elsewhere in any case.
 */
function prepare() {
  if (opening && Date.now() - opening.at < OPENING_LASTS) return opening;
  const asked = { at: Date.now(), own: fetchOwnResume(), draft: loadRemoteDraft().catch(() => null) }; // no draft: the one in this browser is enough
  asked.own.catch(() => { if (opening === asked) opening = null; }); // asked again on Edit, which says what went wrong
  return (opening = asked);
}

/** Back to the page as it was before editing: leave edit mode (editing.js calls it before the app routes). */
export function leaveIfLeft() {
  if (editing && !isEditUrl()) stopEditing();
}

export const isEditing = () => editing;

/** The resume viewer's theme picker: in edit mode the choice becomes the portfolio's theme. */
export function setResumeTheme(name) {
  if (!editing) return;
  // this site's look (mz-config resume.theme); meta.theme stays the registry's theme
  setCfg(["resume", "theme"], name === (ed.resume.meta?.theme || "portfolio") ? "" : name);
  changed();
  toast(`This site's resume theme is now ${name}. Publish to keep it.`);
}

/** Who may edit what's on screen: "own", "preview" or null. */
function editKind() {
  const vm = api?.state.vm;
  if (!vm || EMBEDDED) return null;
  if (vm.source.type === "preview") return "preview";
  if (storage()?.owns(vm.source)) return "own";
  // The hour-long Google sign-in ran out while editing: stay, publishing renews it
  if (editing && ed.user && googleSessionExpired() && vm.source.type === "gd" && vm.source.id === googleHome()) return "own";
  return null;
}

/** Runs after every portfolio render: adds the Edit button, or every Edit affordance. */
export function afterRender() {
  document.querySelector(".ed-start")?.remove();
  const kind = editKind();
  if (!kind) {
    if (editing) leaveEditing();
    return;
  }
  // an older ?edit link becomes <page>/edit
  if (new URLSearchParams(location.search).has("edit")) history.replaceState(history.state, "", editPath(location.href));
  const wantsEdit = isEditUrl();
  if (editing) {
    // Back to a page without /edit: that's leaving edit mode
    if (!wantsEdit) return stopEditing();
    if (followRenamedProject() || followRenamedTab()) return;
    decorate();
    syncResumeEditor();
    return;
  }
  if (wantsEdit) {
    enterEdit(kind);
    return;
  }
  const label = startLabel();
  const ahead = () => kind === "own" && !editing && prepare();
  const button = h("button.ed-start", { type: "button", "aria-label": label, title: label, onclick: () => enterEdit(kind), onpointerenter: ahead, onpointerdown: ahead, onfocus: ahead }, svgIcon(ICONS.pencil), h("span", "Edit"));
  (window.requestIdleCallback || setTimeout)(() => button.isConnected && ahead());
  // The banner's free corner. A project's or post's bar has Back there: it goes beside the theme switch
  const bar = document.querySelector(".page-bar-tools");
  if (bar) bar.prepend(button);
  else document.querySelector(".profile-banner")?.append(button);
}

/** What the Edit button edits here. */
function startLabel() {
  const page = api.state.page || "";
  if (page.startsWith("project:")) return "Edit project";
  if (page.startsWith("post:")) return "Edit post";
  if (page.startsWith("tab:")) return "Edit page";
  if (page === "blog") return "Edit blog";
  return "Edit portfolio";
}

/** Called by app.js when navigating away from a portfolio: no edit UI may stay behind. */
export function leaveEditing() {
  document.querySelector(".ed-start")?.remove();
  if (!editing && !ui) return;
  editing = false;
  leaveUi();
}

// ============================================================================
// ENTER / LEAVE
// ============================================================================

async function enterEdit(kind) {
  if (entering || editing) return; // double click
  entering = true;
  const button = document.querySelector(".ed-start");
  const label = button?.querySelector("span:not(.icon)");
  button?.setAttribute("aria-busy", "true");
  if (label) label.textContent = "Opening…";
  try {
    await nextPaint();
    await enterEditNow(kind);
  } finally {
    entering = false;
    button?.removeAttribute("aria-busy");
    if (label) label.textContent = "Edit";
  }
}

let postWanted = false; // came from /edit/post

async function enterEditNow(kind) {
  const { state } = api;
  const post = postWanted;
  postWanted = false;
  const loadId = state.loadId;
  // Navigated away (or signed out) while we were waiting: don't edit that page
  const stale = () => state.loadId !== loadId || editKind() !== kind;
  document.querySelector(".ed-start")?.setAttribute("disabled", "");
  ed.user = session()?.user || null;
  if (kind === "preview") {
    const resume = await previewToEdit(state.data.resume || {});
    if (stale()) return;
    if (!resume) {
      // closed without choosing: stay on the page, with the draft untouched
      setEditParam(false);
      return void api.rerender(state.data.resume);
    }
    if (resume !== ed.resume) begin(resume, { type: "local" });
  } else {
    let own = null;
    const asked = prepare();
    try {
      own = await showWorking(asked.own);
    } catch (e) {
      toast(e.message, "error");
      document.querySelector(".ed-start")?.removeAttribute("disabled");
      return;
    }
    opening = null; // used once: next time, what's published by then
    if (stale()) return;
    const local = readDraft({ local: !own });
    begin(
      own ? own.resume : { ...blankScaffold(), basics: { name: ed.user?.name || "" } },
      own ? own.source : { type: "local" },
      // the kept draft isn't written over until its owner has chosen
      { base: own ? prune(own.resume) : null, savedAt: own?.source.updatedAt || null, draft: false },
    );
    await offerDraft(local, own, showWorking(asked.draft));
    saveDraft();
  }
  if (stale()) return;
  editing = true;
  setEditParam(true, { push: true });
  mountUi(kind);
  await rerenderNow();
  if (post && kind === "own") newPost();
}

/**
 * What the Edit button edits on a preview. This browser keeps one unpublished
 * portfolio, so an example or an imported file never replaces a draft without
 * asking. null: closed without choosing.
 */
async function previewToEdit(shown) {
  const same = (a, b) => JSON.stringify(prune(a)) === JSON.stringify(prune(b));
  if (ed.resume && ed.source?.type === "local" && same(ed.resume, shown)) return ed.resume; // back to it, with its undo steps
  const kept = readDraft({ local: true });
  if (kept && !same(kept.resume, shown) && !same(kept.resume, templateResume())) {
    const choice = await choiceDialog("Continue your draft?",
      h("p", `You have an unpublished portfolio in this browser, edited ${ago(kept.editedAt)}. Editing this one instead replaces it.`),
      [["replace", "Replace it"], ["draft", "Continue draft", "primary"]]);
    if (!choice) return null;
    if (choice === "draft") return kept.resume;
  }
  return structuredClone(shown);
}

/** Offers to continue a newer draft from this browser or from GitHub (another device). */
async function offerDraft(local, own, saved) {
  const candidates = [];
  // own.source.parts: a linked account's copies (the draft may be from before linking)
  const mine = own ? [own.source, ...Object.values(own.source.parts || {})].filter(Boolean) : [];
  const sameResume = (d) => (own ? mine.some((s) => s.type === d?.source?.type && s.id === d.source.id) : d?.source?.type === "local");
  if (local?.dirty && sameResume(local)) candidates.push({ where: "this browser", at: local.editedAt, resume: local.resume, from: local.source?.updatedAt });
  const remote = await saved;
  if (remote && (!own || (remote.gistId || null) === (own.source.id || null))) candidates.push({ where: "your account (saved draft)", at: remote.savedAt, resume: remote.resume, from: remote.updatedAt });
  if (!candidates.length) return;
  const newest = candidates.sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
  if (JSON.stringify(prune(newest.resume)) === JSON.stringify(ed.base)) return;
  const choice = await choiceDialog("Continue your draft?",
    h("p", `You have unpublished changes from ${newest.where}, edited ${ago(newest.at)}.`,
      own && newest.from && newest.from !== own.source.updatedAt
        ? ` The portfolio was published again ${ago(own.source.updatedAt)}, after this draft was started: publishing the draft replaces those changes.` : ""),
    [["published", "Start from published"], ["draft", "Continue draft", "primary"]]);
  // closed without choosing: keep the draft, never drop work by accident
  if (choice !== "published") {
    ed.resume = newest.resume;
    changed();
  }
}

/** Done: like Back, when edit mode was entered from this page. */
/** × in the resume or post window: out of editing, on the same page as visitors see it. */
function closeEditing() {
  navigate(editPath(location.href, false));
}

function exitEdit() {
  if (history.state?.mzEdit) {
    history.back(); // the popstate leaves edit mode (afterRender)
    return;
  }
  stopEditing();
}

function stopEditing() {
  if (ed.dirty) toast("Your unpublished changes are kept as a draft. Click Edit to continue.");
  editing = false;
  leaveUi();
  setEditParam(false);
  // A preview has nowhere to publish: what you edited is what it shows
  if (editKind() === "preview") api.setPublished(structuredClone(ed.resume));
  api.rerender(api.state.data.resume);
}

function leaveUi() {
  closePopover();
  aiChat?.closePanel();
  document.querySelector(".ed-start")?.remove();
  ui?.remove();
  ui = null;
  tools = null;
  ed.root = null;
  document.querySelector(".ed-settings-dialog")?.close();
  document.body.classList.remove("is-editing");
  bindControls({});
}

/** <page>/edit in the address. Entering from a normal page adds a history entry, so Back leaves. */
function setEditParam(on, { push = false } = {}) {
  if (on === isEditUrl()) return;
  const href = editPath(location.href, on);
  if (on && push) history.pushState({ mzEdit: true }, "", href);
  else history.replaceState(history.state, "", href);
}

// ============================================================================
// RENDERING
// ============================================================================

// a change that's already on the page as typed (a tab's text) doesn't redraw it
let keepOnce = false;
const keepPage = () => (keepOnce = true);

function scheduleRerender() {
  if (!editing) return;
  if (keepOnce) {
    keepOnce = false;
    return;
  }
  clearTimeout(rerenderTimer);
  rerenderTimer = setTimeout(() => {
    // Don't rebuild the page under someone typing in another field on it;
    // re-render once they leave it
    const active = document.activeElement;
    if (active?.closest?.(".ed-inline, .ed-keep")) active.addEventListener("blur", scheduleRerender, { once: true });
    else rerenderNow(); // settings sit beside the page, which stays live
  }, 220);
}

async function rerenderNow() {
  clearTimeout(rerenderTimer);
  if (api.state.vm?.source.type === "preview") {
    try {
      sessionStorage.setItem("mz-preview-json", JSON.stringify(ed.resume)); // survives a reload
    } catch {
      /* too large — the draft in localStorage still has it */
    }
  }
  await api.rerender(ed.resume);
}

async function onPublished() {
  api.setPublished(structuredClone(ed.resume));
  try {
    await clearRemoteDraft();
  } catch {
    /* nothing saved there */
  }
}

/** A renamed project changes its URL: follow it instead of showing "not found". */
function followRenamedProject() {
  const sub = parsePath().sub;
  const { vm, base } = api.state;
  const wanted = ed.projectIndex;
  if (wanted == null || sub?.name !== "project") return false;
  const p = vm.projects.find((x) => x.fromResume !== false && x.order === wanted);
  if (!p || sub.param === p.slug) return false;
  history.replaceState(history.state, "", `${base}/project/${encodeURIComponent(p.slug)}/edit/edit${location.search}`);
  api.rerender(ed.resume);
  return true;
}

// ============================================================================
// DECORATE — an Edit button on every object
// ============================================================================

// The cards of each section, in the same order as the view model's list
const ITEM_SELECTOR = {
  work: ".entry", volunteer: ".entry", education: ".entry", awards: ".entry", certificates: ".entry",
  publications: ".entry", interests: ".card", languages: ".chip-card", references: ".quote",
  skills: ".skill-group", projects: ".project-card",
};

// Links and buttons of the portfolio itself don't act while editing (the
// edit controls, tabs and the editing bars still do)
const INERT = [
  ".profile-actions a", ".profile-actions button:not([class*='ed-'])", ".profile-links a", ".profile-facts a",
  ".project-hero-actions a", ".glance-links a", ".entry-link", ".entry-subtitle a", ".contact-link",
  ".post-card a", ".project-card a", ".prose a", ".detail a.btn",
].map((s) => `#app ${s}`).join(", ");

function markInert() {
  for (const el of document.querySelectorAll(INERT)) {
    if (el.closest(".ed-tools, .ed-strip, .ed-photo, .ed-chips, .account-menu, [data-contact], .profile-more") || el.matches(".profile-actions > .btn-primary")) continue;
    el.classList.add("ed-inert");
    el.setAttribute("aria-disabled", "true");
    el.tabIndex = -1;
  }
}

function blockInert(e) {
  if (!editing) return;
  const el = e.target.closest?.(".ed-inert");
  if (!el) return;
  e.preventDefault();
  // Buttons do their work in their own click handler: stop it from getting there
  if (el.tagName === "BUTTON") e.stopPropagation();
}

function decorate() {
  const page = api.state.page || "";
  document.body.classList.add("is-editing");
  markInert();
  if (!document.documentElement.dataset.edInert) {
    document.documentElement.dataset.edInert = "1";
    document.addEventListener("click", blockInert, true);
  }

  ui?.page(pageName(page), page.startsWith("project:") ? "Project" : page.startsWith("tab:") ? "Tab" : "Page");
  decorateHeader();
  decorateTabsNav();
  syncHidden();
  if (page === "profile") decorateProfile();
  else if (page.startsWith("project:")) decorateProject(decodeURIComponent(page.slice(8)));
  else if (page === "blog" || page.startsWith("series:")) decorateBlog(page === "blog");
  else if (page.startsWith("post:")) decoratePost(decodeURIComponent(page.slice(5)));
  else if (page.startsWith("tab:")) decorateTab(decodeURIComponent(page.slice(4)));
  ui?.settle();
  tools?.page(page === "profile");
}

/** The page's name in the status bar. */
function pageName(page) {
  const { vm } = api.state;
  const param = (n) => decodeURIComponent(page.slice(n));
  if (page === "profile") return "Home page";
  if (page === "blog") return "Blog";
  if (page.startsWith("series:")) return `Series · ${vm.posts.find((x) => x.series && seriesSlug(x.series) === param(7))?.series || param(7)}`;
  if (page.startsWith("project:")) return `Project · ${vm.projects.find((x) => x.slug === param(8))?.name || param(8)}`;
  if (page.startsWith("post:")) return `Post · ${vm.posts.find((x) => x.slug === param(5))?.title || param(5)}`;
  if (page.startsWith("tab:")) return `Tab · ${cfg().tabs.find((x) => x.slug === param(4))?.label || param(4)}`;
  return "";
}

/** Insert → Section ▾: adds a section (or an entry to it) on the home page. */
function addSectionFromRibbon(key) {
  // About is one text: if it's there already, go to it rather than replace it
  const about = () => (ed.resume.basics?.summary ? focusLater('#view section[data-section="about"] [data-path]') : addAbout());
  const add = () => (key === "projects" ? addProject() : key === "about" ? about() : addItem(key));
  if (api.state.page === "profile") return add();
  navigate(`${api.state.base}/edit`);
  setTimeout(add, 450);
}

/** Insert → Post: a new post, in the post window. */
function newPost() {
  if (api.state.page === "blog") {
    ed.newPost = true;
    return rerenderNow();
  }
  mountPostEditor(document.getElementById("view"), null);
}

// ---------- site settings: an overlay over the page ----------

let settingsDialog = null;
let staleSinceSettings = false;

/** "Edit with AI": accepted changes go through changed(), like any other edit (undo, drafts, publish). */
let aiChat = null; // ai/chat.js, once opened
async function openAiEdit() {
  const [chat, { applyChange }] = await Promise.all([import("../ai/chat.js"), import("../ai/prompts.js")]);
  aiChat = chat;
  chat.openAiPanel({
    mode: "edit",
    getResume: () => ed.resume,
    onApply: (change, request) => {
      applyChange(ed.resume, change, request);
      changed();
    },
  });
}

/**
 * Full screen on phones; a large panel with the groups in a side menu on desktop.
 * card: the setting to open at (Design → Colors…); none opens the list of all of them.
 */
function openSettings(card = "") {
  focusSetting(card);
  const show = () => {
    const el = card && settingsDialog?.querySelector(`#set-${card}`);
    if (!el) return;
    el.scrollIntoView({ block: "start" });
    (el.querySelector("input, select, button, textarea") || el).focus({ preventScroll: true });
  };
  if (settingsDialog) {
    renderPanel();
    return show();
  }
  const slot = h("div", { id: "ed-panel" });
  const dialog = openOverlay({
    title: "Site settings",
    content: slot,
    drawer: true,
    onClose: () => {
      settingsDialog = null;
      if (ed.root === dialog) ed.root = null;
      if (staleSinceSettings && editing) {
        staleSinceSettings = false;
        rerenderNow();
      }
    },
  });
  settingsDialog = dialog;
  ed.root = dialog;
  renderPanel();
  if (card) show();
  else dialog.querySelector(".ed-search")?.focus();
}

// ---------- custom pages (tabs): edited on the page itself ----------

/** The resume's list of custom pages (created when missing). */
function tabsList() {
  const root = cfgRoot(true);
  if (!Array.isArray(root.tabs)) root.tabs = [];
  return root.tabs;
}

async function addTab() {
  const list = tabsList();
  if (list.length >= 8) return toast("A portfolio can have up to 8 extra tabs.", "error");
  const labels = new Set(list.map((t) => t?.label));
  let label = "New tab";
  for (let n = 2; labels.has(label); n++) label = `New tab ${n}`;
  list.push({ label, type: "markdown", content: "" });
  ed.tabIndex = list.length - 1;
  // its name is selected in the tab, ready to type over; the empty tab offers Code or A website
  ed.renameNewTab = true;
  changed();
  await rerenderNow();
  const t = cfg().tabs.find((x) => x.index === ed.tabIndex);
  if (t) navigate(`${api.state.base}/tab/${encodeURIComponent(t.slug)}/edit`);
}

/**
 * The tabs in the header, while editing: like a browser's. × on a tab you added deletes it (an
 * empty one at once, one with content after asking); the Blog tab has an eye instead, which hides
 * it (View → Hidden shows it again); Home stays. The + at the end adds a tab and opens it.
 */
function decorateTabsNav() {
  syncHidden();
  const inner = document.querySelector("#app .tabs .tabs-inner");
  if (!inner || inner.querySelector(".ed-tab-new")) return;
  for (const t of cfg().tabs.filter((x) => x.type === "link")) {
    const a = inner.querySelector(`a.tab[data-tab="${CSS.escape(t.slug)}"]`);
    if (a) a.href = `${api.state.base}/tab/${encodeURIComponent(t.slug)}/edit`;
  }
  for (const a of inner.querySelectorAll("a.tab")) {
    const key = a.dataset.tab;
    const isBlog = key === "blog";
    const t = cfg().tabs.find((x) => x.slug === key);
    if (!isBlog && !t) continue; // Home can't go
    const name = (a.querySelector(".tab-label") || a).textContent.trim();
    const what = isBlog ? `Hide the “${name}” tab` : `Delete the “${name}” tab`;
    a.classList.add("has-x");
    a.after(h(`button.ed-tab-x${isBlog ? ".is-hide" : ""}`, {
      type: "button", title: what, "aria-label": what,
      onclick: () => (isBlog ? hideBlog() : deleteTab(t.index)),
    }, svgIcon(isBlog ? ICONS.eyeOff : ICONS.close)));
  }
  // + adds a text tab and opens it, its name ready to type; an empty tab offers Code or A website itself
  inner.appendChild(h("button.ed-tab-new", { type: "button", title: "New tab", "aria-label": "New tab", onclick: () => addTab() }, svgIcon(ICONS.plus)));
}

/** View → Hidden ▾: everything hidden from visitors, in one place, each shown again with a click. */
function syncHidden() {
  const c = cfg();
  const shown = (msg) => { changed(); toast(msg); };
  ui?.hidden([
    ...(api.state.vm?.posts?.length > 0 && !c.blog?.enabled ? [{ kind: "tab", label: "Blog tab", icon: "blog", onclick: () => showBlog(true) }] : []),
    ...c.sections.hide.map((key) => ({ kind: "section", label: `${SPEC[key]?.label || (key === "about" ? "About" : cap(key))} section`, icon: "layers", onclick: () => toggleSection(key, false) })),
    ...(ed.resume ? filledKeys().filter((k) => !placeOf(k)).map((k) => ({ kind: "detail", label: itemName(k), icon: "user", onclick: () => { setPlace(k, k === "email" || !BASIC_KEYS.includes(k) ? "links" : "lines"); shown(`${itemName(k)} is shown again.`); } })) : []),
    ...c.projects.exclude.map((name) => ({ kind: "repo", label: `${name} (repo)`, icon: "folder", onclick: () => { setCfg(["projects", "exclude"], cfg().projects.exclude.filter((x) => x !== name)); shown(`"${name}" is shown again.`); } })),
  ]);
}

/** × on a custom tab: an empty one goes at once, one with content after asking. Undo brings it back. */
async function deleteTab(i) {
  const t = tabsList()[i];
  if (!t) return;
  const empty = !t.url && !(typeof t.content === "string" && t.content.trim());
  if (!empty) {
    const choice = await choiceDialog(`Delete the "${t.label}" tab?`, h("p", "The tab and its content are removed when you publish. You can undo this until then."),
      [["cancel", "Keep it"], ["delete", "Delete tab", "primary"]]);
    if (choice !== "delete") return;
  }
  const slug = cfg().tabs.find((x) => x.index === i)?.slug;
  tabsList().splice(i, 1);
  ed.tabIndex = null;
  changed();
  toast(`"${t.label}" deleted. ${tip("undo", "Undo")} brings it back.`);
  if ((api.state.page || "") === `tab:${slug}`) navigate(`${api.state.base}/edit`);
  else rerenderNow();
}

/** The Blog tab: hidden with its eye, back from View → Hidden (or Site settings → Blog). */
function hideBlog() { showBlog(false); }
function showBlog(on) {
  setCfg(["blog", "enabled"], on);
  changed();
  toast(on ? "The Blog tab is back." : `Blog tab hidden. View → Hidden shows it again, or ${tip("undo", "Undo")}.`);
  const page = api.state.page || "";
  if (!on && (page === "blog" || page.startsWith("post:"))) navigate(`${api.state.base}/edit`);
  else if (on) navigate(`${api.state.base}/blog/edit`);
  else rerenderNow();
}

function decorateTab(slug) {
  const tab = cfg().tabs.find((t) => t.slug === slug);
  const page = document.querySelector("#view .tab-page");
  if (!tab || !page || page.dataset.edTab) return;
  page.dataset.edTab = "1";
  const i = tab.index;
  ed.tabIndex = i;
  const raw = () => tabsList()[i] || {};
  const body = page.querySelector(".tab-page-body");

  renameInNav(slug, raw);

  // ---- move / delete, in the ribbon's Tab tab
  const move = (d) => {
    const list = tabsList();
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    ed.tabIndex = j;
    changed();
  };
  const remove = () => deleteTab(i);
  const list = tabsList();
  const tabTools = ["tab", "Tab", [
    rbGroup("Order", rbButton("arrowLeft", "Move left", () => move(-1), { keep: false, pressed: undefined }), rbButton("arrowRight", "Move right", () => move(1), { keep: false })),
    rbGroup("Remove", rbButton("trash", "Delete tab", remove, { big: true, keep: false, cls: ".is-danger" })),
  ]];
  if (i === 0) tabTools[2][0].querySelector("button").disabled = true;
  if (i === list.length - 1) tabTools[2][0].querySelectorAll("button")[1].disabled = true;

  // ---- what kind of content this tab holds
  const t = raw();
  const isWeb = t.type === "link" || t.type === "embed";
  const fromFile = !isWeb && t.url && !t.content; // loaded from a GitHub file: shown, not edited here
  // a new kind of content redraws the tab at once (the editor keeps its mode)
  const setType = (type) => {
    if (raw().type === type) return;
    raw().type = type;
    if ((type === "markdown" || type === "html") && typeof raw().content !== "string") raw().content = "";
    changed();
    rerenderNow();
  };
  const startMd = t.type === "code" && t.content
    ? `\`\`\`${t.language || ""}\n${t.content.replace(/\n$/, "")}\n\`\`\``
    : t.type === "markdown" ? t.content || "" : "";

  // ---- Website: an address bar over the site itself, in the same box as the text
  const url = h("input.ed-tab-url", { type: "url", inputmode: "url", placeholder: "Paste a web address: https://…", "aria-label": "Web address", value: isWeb ? t.url || "" : "" });
  const how = (type) => h("button.ed-seg-btn", { type: "button", "aria-pressed": String((isWeb ? t.type : "embed") === type), title: type === "embed" ? "The site shows inside this tab" : "The tab opens the site in a new browser tab", onclick: () => {
    if (!/^https:\/\//i.test(url.value.trim())) return url.focus();
    raw().url = url.value.trim();
    setType(type);
  } }, svgIcon(ICONS[type === "embed" ? "monitor" : "external"]), type === "embed" ? "Show it here" : "Link to it");
  const commitUrl = () => {
    const v = url.value.trim();
    if (!v) return;
    const err = validateField("url", v);
    if (err || !/^https:\/\//i.test(v)) return toast("Use a full https:// address.", "error");
    if (v === raw().url && isWeb) return;
    raw().url = v;
    delete raw().preview;
    // what the site allows, saved with the tab so visitors don't have to ask
    lookupEmbed(v).then((info) => {
      if (info && raw().url === v) {
        raw().preview = info;
        changed({ key: `tab.${i}.preview` });
      }
    });
    if (!isWeb) setType("embed");
    else {
      changed();
      rerenderNow();
    }
  };
  url.addEventListener("change", commitUrl);
  url.addEventListener("keydown", (e) => e.key === "Enter" && (e.preventDefault(), commitUrl()));
  const webBar = h("div.ed-tab-webbar", { hidden: true },
    h("label.ed-tab-urlbox", svgIcon(ICONS.globe), url),
    h("div.ed-seg", { role: "group", "aria-label": "How visitors see it" }, how("embed"), how("link")),
    t.type === "embed" ? h("label.ed-tab-height", h("span", "Height"), numberInput(() => raw().height || 640, (v) => { raw().height = v; changed(); })) : null);
  // no address yet: what this mode does, in the box where the site will show
  const webEmpty = h("div.ed-tab-web-empty", { hidden: true },
    svgIcon(ICONS.globe),
    h("strong", "Show another site in this tab"),
    h("p", "Paste its address above. Video, music, design and document sites use their official players; a site that doesn't allow it gets a card that opens it."));

  // ---- the tab is edited where it shows, inside the portfolio window: one mode switch in the title
  // bar (Write · Markdown · HTML · Website), Home and Insert get the text tools, Sections its headings
  const TEXT = ["write", "markdown", "html"];
  const tabMode = () => (TEXT.includes(remember("mz-tab-view")) ? remember("mz-tab-view") : "write");
  const setTabMode = (m) => remember("mz-tab-view", m);
  ui?.pageTools(...tabTools[2]);
  const editBox = h("div.ed-tab-edit.card.ed-keep", webBar, webEmpty);
  let te = null;
  let webOn = false;
  let modeSet = null;
  function showWeb(on) {
    webOn = on;
    webBar.hidden = !on;
    webEmpty.hidden = !on || isWeb;
    te?.hide(on);
    showStart();
    if (on) {
      ui?.tools({});
      ui?.outline(null);
      if (!isWeb) requestAnimationFrame(() => url.focus());
    } else {
      ui?.tools({ home: homeTools, insert: insertTools });
      drawOutline();
    }
    ui?.where(`${raw().label || "Tab"} · ${on ? "Website" : { write: "Write", markdown: "Markdown", html: "HTML" }[te?.view || "write"]}`);
  }
  function setMode(k) {
    if (k === "web") {
      te?.flush();
      modeSet?.set("web");
      return showWeb(true);
    }
    setTabMode(k);
    if (isWeb) {
      // back to text: the address goes (Ctrl+Z brings it back), the text comes back
      const r = raw();
      for (const x of ["url", "height", "preview"]) delete r[x];
      r.content = typeof r.content === "string" ? r.content : "";
      setType(k === "html" ? "html" : "markdown");
      return;
    }
    modeSet?.set(k);
    te.setView(k);
    showWeb(false);
  }
  modeSet = ui?.modes({
    options: [
      { key: "write", label: "Write", icon: "pencil", title: "Formatted text, as visitors see it" },
      { key: "markdown", label: "Markdown", icon: "markdown", title: "The same text as Markdown" },
      { key: "html", label: "HTML", icon: "code", title: "HTML, CSS and JavaScript, run as a page in the tab" },
      { key: "web", label: "Website", icon: "globe", title: "Show another site in this tab, or link to it" },
    ],
    value: isWeb ? "web" : tabMode(),
    onChange: setMode,
  }) || null;

  // ---- an empty tab: ways to start that fit the mode it's in
  let homeTools = [];
  let insertTools = [];
  const startOpt = (icon, label, sub, onclick) => h("button.ed-tab-start-opt", { type: "button", onclick },
    svgIcon(ICONS[icon]), h("span.ed-tab-start-text", h("strong", label), h("span", sub)));
  /** Puts a starting point in the Markdown or HTML box, as if typed (so it's kept, and Ctrl+Z works). */
  const fill = (area, text) => {
    area.value = text;
    area.dispatchEvent(new Event("input"));
    area.focus();
    area.setSelectionRange(text.length, text.length);
    showStart();
  };
  const STARTS = {
    write: () => [
      startOpt("code", "Code", "HTML, CSS and JavaScript, shown as a page", () => setMode("html")),
      startOpt("globe", "A website", "Show another site in this tab, or link to it", () => setMode("web")),
    ],
    markdown: () => [
      startOpt("heading", "An outline", "A heading, a line about the tab and a list", () => fill(te.mdArea, MD_STARTS.outline)),
      startOpt("list", "A table", "Rows and columns, written as Markdown", () => fill(te.mdArea, MD_STARTS.table)),
      startOpt("codeBlock", "A code block", "Code shown with its colors", () => fill(te.mdArea, MD_STARTS.code)),
      startOpt("globe", "A website", "Show another site in this tab, or link to it", () => setMode("web")),
    ],
    html: () => [
      startOpt("doc", "A page", "A heading and text, with its own style", () => fill(te.htmlArea, HTML_STARTS.page)),
      startOpt("layers", "Cards", "A grid of cards that fits any screen", () => fill(te.htmlArea, HTML_STARTS.cards)),
      startOpt("zap", "A live demo", "A button that runs JavaScript", () => fill(te.htmlArea, HTML_STARTS.demo)),
      startOpt("globe", "A website", "Show another site in this tab, or link to it", () => setMode("web")),
    ],
  };
  const startHead = h("p.ed-tab-start-head");
  const startOpts = h("div.ed-tab-start-opts");
  const startBox = h("div.ed-tab-start", { role: "group", "aria-label": "Start with" }, startHead, startOpts);
  let startFor = "";
  function showStart() {
    if (!te) return;
    startBox.hidden = webOn || !te.isEmpty();
    if (startBox.hidden || startFor === te.view) return;
    startFor = te.view;
    startHead.textContent = te.view === "write" ? "Or start with" : "Start with";
    startOpts.replaceChildren(...STARTS[te.view]());
  }
  function drawOutline() {
    if (!te || webOn) return;
    const items = te.headings();
    ui?.outline({ title: raw().label || "This tab", items, pick: (k) => te.goToHeading(items[k]), empty: "Headings you add (Home → Heading) show here, so you can jump between them." });
  }
  let outlineTimer = null;
  const drawOutlineLater = () => { clearTimeout(outlineTimer); outlineTimer = setTimeout(drawOutline, 300); };
  if (isWeb) {
    // the site as visitors see it, under its address bar, in the tab's one box
    body.before(editBox);
    editBox.append(body);
  } else {
    const startView = t.type === "html" && tabMode() !== "markdown" ? "html" : tabMode();
    te = createTextEditor({
      body: t.type === "html" ? "" : startMd,
      html: t.type === "html" ? t.content || "" : null,
      allowHtml: true,
      view: startView,
      label: `${raw().label || "Tab"} text`,
      kind: () => `tab-${slug}`,
      onEdit: () => { showStart(); drawOutlineLater(); },
      onChange: () => {
        const c = te.content();
        const r = raw();
        if (r.type === "link" || r.type === "embed") return;
        if (r.type !== c.type) { r.type = c.type; delete r.language; delete r.url; }
        if (r.content === c.content) return;
        r.content = c.content;
        // the page shows what's typed already: no need to draw it again under the caret
        keepPage();
        changed({ key: `tab.${i}.content` });
      },
    });
    if (startView !== tabMode()) setTabMode(startView);
    modeSet?.set(startView);
    // beside the visitors' box (which still fills in as it loads), not in it
    editBox.append(...te.els, startBox);
    body.hidden = true;
    body.after(editBox);
    const b2 = te.btn;
    homeTools = [
      rbGroup("Text", b2("bold", "Bold", "bold"), b2("italic", "Italic", "italic"), b2("strike", "Strikethrough", "strike"), b2("code", "Code", "code")),
      rbGroup("Paragraph", b2("heading", "Heading", "heading", { big: true }), b2("heading", "Subheading", "subheading"), b2("list", "Bullets", "list"), b2("listOrdered", "Numbered", "ordered"), b2("quote", "Quote", "quote")),
    ];
    insertTools = [
      rbGroup("Media", te.imageBtn, te.linkBtn),
      rbGroup("Blocks", b2("codeBlock", "Code block", "codeBlock", { big: true }), b2("divider", "Divider", "divider")),
    ];
    if (fromFile) toast("This tab shows a file from GitHub. Typing here replaces it with your own text.");
  }
  showWeb(isWeb);
}

/** Starting points for an empty tab in Markdown. */
const MD_STARTS = {
  outline: "# About this tab\n\nA line or two on what this page is for.\n\n## What's here\n\n- One thing\n- Another thing\n",
  table: "| Item | Details |\n| --- | --- |\n| First | What it is |\n| Second | What it is |\n",
  code: "```js\nconsole.log(\"Hello\");\n```\n",
};

/** Starting points for an empty tab in HTML: they run as a page in the tab. */
const HTML_STARTS = {
  page: `<style>
  .intro { max-width: 40rem; margin: 0 auto; font-family: system-ui, sans-serif; line-height: 1.6; }
</style>
<section class="intro">
  <h2>Hello</h2>
  <p>Write your page here. It runs as its own page inside this tab.</p>
</section>
`,
  cards: `<style>
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr)); gap: 1rem; font-family: system-ui, sans-serif; }
  .cards article { padding: 1rem; border: 1px solid color-mix(in oklab, currentColor 20%, transparent); border-radius: 0.75rem; }
</style>
<div class="cards">
  <article><h3>One</h3><p>A short description.</p></article>
  <article><h3>Two</h3><p>A short description.</p></article>
  <article><h3>Three</h3><p>A short description.</p></article>
</div>
`,
  demo: `<button id="hello">Click me</button>
<p id="out"></p>
<script>
  let clicks = 0;
  document.getElementById("hello").onclick = () => {
    clicks += 1;
    document.getElementById("out").textContent = "Clicked " + clicks + (clicks === 1 ? " time" : " times");
  };
</script>
`,
};

/** A number box for heights (200 to 2000 px). */
function numberInput(read, write) {
  const input = h("input.input", { type: "number", min: 200, max: 2000, step: 20, value: read(), inputmode: "numeric", "aria-label": "Height in pixels" });
  input.addEventListener("change", () => {
    const v = Math.min(2000, Math.max(200, Number(input.value) || 640));
    input.value = v;
    write(v);
  });
  return input;
}

/**
 * The open tab's name is typed in two places, kept in step as you type: the tab itself (click it,
 * or F2) and the heading on its page. Enter or leaving keeps it, Esc puts it back in both.
 */
function renameInNav(slug, raw) {
  const a = document.querySelector(`#app .tabs a.tab[data-tab="${CSS.escape(slug)}"]`);
  const heading = document.querySelector("#view .tab-page #tab-title");
  if (!a || a.dataset.edRename) return;
  a.dataset.edRename = "1";
  a.title = "Click to rename";
  const label = a.querySelector(".tab-label") || a;
  const MAX = 24;
  let before = raw().label || "";
  const clean = (el) => el.textContent.replace(/\s+/g, " ").trim().slice(0, MAX);
  const mirror = (from) => {
    const to = from === label ? heading : label;
    if (to && to.textContent !== from.textContent) to.textContent = from.textContent;
  };
  const selectAll = (el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  };
  const start = (e) => {
    e?.preventDefault();
    if (label.isContentEditable) return;
    before = raw().label || "";
    label.contentEditable = "plaintext-only";
    label.spellcheck = false;
    a.classList.add("is-renaming");
    label.focus();
    selectAll(label);
  };
  /** keep: store the name typed (in either place); otherwise both show the old one again */
  const finish = (keep, from = label) => {
    if (from === label) {
      if (!label.isContentEditable) return;
      label.contentEditable = "false";
      a.classList.remove("is-renaming");
    }
    const v = clean(from);
    if (!keep || !v || v === before) {
      label.textContent = before;
      if (heading) heading.textContent = before;
      if (keep && !v) toast("A tab needs a name.", "error");
      return;
    }
    raw().label = v;
    changed();
  };
  const keys = (el) => (e) => {
    if (e.key === "Enter") { e.preventDefault(); el.blur(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false, el); el.blur(); }
    else if (el.textContent.length >= MAX && e.key.length === 1 && getSelection().isCollapsed) e.preventDefault();
  };
  // a click on the open tab renames it; other tabs still just open
  a.addEventListener("click", (e) => {
    if (label.isContentEditable) e.preventDefault();
    else if (a.getAttribute("aria-current") === "page") start(e);
  });
  label.addEventListener("keydown", keys(label));
  label.addEventListener("input", () => mirror(label));
  label.addEventListener("blur", () => finish(true, label));
  a.addEventListener("keydown", (e) => e.key === "F2" && start(e));
  // the heading on the page: always typed on, like the rest of the portfolio
  if (heading) {
    heading.contentEditable = "plaintext-only";
    heading.spellcheck = false;
    heading.classList.add("ed-inline");
    heading.title = "The tab's name";
    heading.addEventListener("focus", () => { before = raw().label || ""; });
    heading.addEventListener("keydown", keys(heading));
    heading.addEventListener("input", () => mirror(heading));
    heading.addEventListener("blur", () => finish(true, heading));
  }
  if (ed.renameNewTab) {
    ed.renameNewTab = false;
    requestAnimationFrame(() => start());
  }
}

/** A renamed page changes its address: follow it. */
function followRenamedTab() {
  const sub = parsePath().sub;
  if (sub?.name !== "tab" || ed.tabIndex == null) return false;
  const tabs = cfg().tabs;
  if (tabs.some((x) => x.slug === sub.param)) return false;
  const t = tabs.find((x) => x.index === ed.tabIndex);
  if (!t) return false;
  // the new address, still in edit mode when editing
  const next = `${api.state.base}/tab/${encodeURIComponent(t.slug)}${location.search}`;
  history.replaceState(history.state, "", isEditUrl() ? editPath(new URL(next, location.origin).href, true) : next);
  api.rerender(ed.resume);
  return true;
}

/** Header: name and title typed in place, photo and banner on themselves, contact details in a strip. */
function decorateHeader() {
  const info = document.querySelector(".profile-info");
  if (!info) return;
  inlinePaths(info);

  const photoCfg = String(cfg().profile.photo || "");
  photoEditor(info.querySelector(".profile-photo"), {
    mode: photoCfg === "none" ? "none" : /^(gh|github)$/.test(photoCfg) ? "gh" : photoCfg ? "custom" : "auto",
    onSet: (v) => {
      setCfg(["profile", "photo"], v || undefined);
      changed({ key: "cfg.profile.photo" });
    },
  });

  const banner = document.querySelector(".profile-banner");
  if (banner && !banner.querySelector(".ed-image-menu")) {
    banner.appendChild(h("div.ed-banner-tools", imageMenu(imageItems(banner, {
      kind: "banner", current: String(cfg().banner.image || ""), removeLabel: "Use the color gradient", linkTitle: "Banner from a link",
      onSet: (v) => {
        setCfg(["banner", "image"], v || undefined);
        changed({ key: "cfg.banner.image" });
      },
    }), { label: "Change the banner image" })));
  }
  // what the header can still get: from the + after its buttons, and from Insert → Contact
  const adds = [
    { label: "A link…", icon: "link", onclick: (b) => addLinkBox(b) },
    ...BASIC_KEYS.filter((k) => !itemValue(k)).map((k) => ({ label: BASIC_NAMES[k], icon: { email: "mail", phone: "phone", url: "globe", location: "pin" }[k], onclick: (b) => itemBox(b, k) })),
  ];
  ui?.details(adds);

  // Contact details are edited where they show: tap one (also inside the ⋯
  // menu) and a small box opens. Drag them to reorder or to move between the
  // buttons, the lines under your name and the ⋯ menu.
  const details = info.querySelector(".profile-details");
  if (!details || details.dataset.edContact) return;
  details.dataset.edContact = "1";
  ensureMoreMenu(details);
  details.addEventListener("click", (e) => {
    if (dragEndedAt && Date.now() - dragEndedAt < 300) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const resumeBtn = e.target.closest(".profile-actions > .btn-primary");
    const el = e.target.closest("[data-contact]");
    if (!el && !resumeBtn) return;
    e.preventDefault();
    e.stopPropagation();
    if (resumeBtn) return goToResumeEditor();
    const inMenu = el.closest(".account-menu");
    const anchor = inMenu ? details.querySelector(".profile-more > button") : el;
    if (inMenu) inMenu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    itemBox(anchor, el.dataset.contact);
  }, true);
  const plus = h("button.profile-link.ed-contact-plus", { type: "button", title: "Add a link or a contact detail" }, svgIcon(ICONS.plus));
  details.querySelector(".profile-more").after(dropdown({
    button: plus, label: "Add a link or a contact detail", className: ".ed-contact-add",
    items: adds.map((x) => ({ label: x.label, icon: x.icon, onclick: () => x.onclick(plus) })),
  }));
  enableContactDrag(details);
  for (const el of details.querySelectorAll("[data-contact]")) {
    el.classList.add("ed-contact-target");
    el.title = "Tap to edit, drag to move";
  }
  const resumeBtn = details.querySelector(".profile-actions > .btn-primary");
  if (resumeBtn) {
    resumeBtn.classList.add("ed-contact-target");
    resumeBtn.title = "Your resume: opens its editor";
  }
}

/* ---------- header contact details ---------- */

const KNOWN_NETWORKS = { "linkedin.com": "LinkedIn", "github.com": "GitHub", "gitlab.com": "GitLab", "x.com": "X", "twitter.com": "X", "instagram.com": "Instagram", "youtube.com": "YouTube", "behance.net": "Behance", "dribbble.com": "Dribbble", "medium.com": "Medium", "facebook.com": "Facebook", "stackoverflow.com": "Stack Overflow" };
const BASIC_KEYS = ["email", "phone", "url", "location"];
const BASIC_NAMES = { email: "Email", phone: "Phone", url: "Website", location: "Location" };
const ACTION_KEYS = { vcard: "Save contact", share: "Share" }; // things visitors can do, placed like the details
const PLACE_NAMES = { links: "a button", lines: "a line under your name", menu: "in the ⋯ menu" };
const profiles = () => (Array.isArray(ed.resume.basics?.profiles) ? ed.resume.basics.profiles : []);
const lower = (k) => String(k || "").toLowerCase();
const placeList = (place) => (cfg().header[place] || []).map(lower);
const placeOf = (key) => ["links", "lines", "menu"].find((p) => placeList(p).includes(key)) || "";
function setPlace(key, place, index = -1) {
  for (const p of ["links", "lines", "menu"]) {
    const next = placeList(p).filter((k) => k !== key);
    if (p === place) next.splice(index < 0 ? next.length : Math.min(index, next.length), 0, key);
    setCfg(["header", p], next);
  }
}
function itemValue(key) {
  const b = ed.resume.basics || {};
  if (key === "location") return [b.location?.city, b.location?.region, b.location?.countryCode].filter(Boolean).join(", ");
  if (ACTION_KEYS[key]) return "on";
  if (BASIC_KEYS.includes(key)) return String(b[key] || "");
  return profiles().find((p) => lower(p.network) === key)?.url || "";
}
/** Hiding only changes this site: said wherever something from the resume is hidden. */
const STILL_PUBLIC = "It stays in your public resume.json, which other sites can read; delete it to take it out.";
const afterHiding = (key) => (onRequestOf(ed.resume).includes(key) ? "Only you have it: it's in your private file." : STILL_PUBLIC);
/** Visitors can't ask for anything once every way to reach the owner is private. */
const unreachable = () => {
  const b = ed.resume.basics || {};
  return (!b.email || onRequestOf(ed.resume).includes("email")) && !profiles().some((p) => p.url && !/github|gitlab/i.test(p.network || ""));
};

/** Who can see one detail (contact.js). Off the public file or in it from the next publish. */
function whoSees(key, { label = "Who can see it" } = {}) {
  const wrap = h("div.ed-seg.ed-seg-field", { role: "radiogroup", "aria-label": label });
  const note = h("p.ed-pop-note", { "aria-live": "polite" });
  const isAsked = () => onRequestOf(ed.resume).includes(key);
  const options = [[false, "Everyone"], [true, "On request"]];
  const paint = () => {
    [...wrap.children].forEach((b, i) => {
      const on = options[i][0] === isAsked();
      b.setAttribute("aria-checked", String(on));
      b.tabIndex = on ? 0 : -1;
    });
    note.textContent = !isAsked() ? "In your public resume.json: anyone can download it, not only recruiters."
      : `Kept in your private file. ${key === "address" ? "It isn't shown on this site." : `Visitors see “${BASIC_NAMES[key]} on request”`}${key === "address" ? "" : unreachable() ? ", but have no way to ask: keep your email or a profile link public." : " and can ask you for it."}`;
  };
  const choose = (asked) => {
    if (asked === isAsked()) return;
    const keys = onRequestOf(ed.resume).filter((k) => k !== key);
    setOnRequest(asked ? [...keys, key] : keys);
    paint();
    changed();
  };
  wrap.append(...options.map(([asked, text]) => h("button.ed-seg-btn", { type: "button", role: "radio", onclick: () => choose(asked) }, asked ? svgIcon(ICONS.lock) : null, text)));
  wrap.addEventListener("keydown", (e) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    choose(!isAsked());
    wrap.querySelector('[aria-checked="true"]').focus();
  });
  paint();
  // a first phone number starts "on request" (changed() in core.js): the open box follows
  const follow = () => setTimeout(paint);
  const access = ed.user ? h("button.link-btn.ed-pop-link", { type: "button", onclick: () => openAccountSettings("contact") }, "Requests and private links") : null;
  return Object.assign(h("div.ed-pop-field", h("span.ed-strip-label", label), wrap, note, access), { follow });
}
const itemName = (key) => BASIC_NAMES[key] || ACTION_KEYS[key] || profiles().find((p) => lower(p.network) === key)?.network || key;
const filledKeys = () => [...BASIC_KEYS.filter((k) => itemValue(k)), ...profiles().filter((p) => p.url && p.network).map((p) => lower(p.network)), ...Object.keys(ACTION_KEYS)];
const boxField = (path, k, list, onCommit) => {
  const el = stripInput(path, list.find(([key]) => key === k), { onCommit: () => { onCommit?.(); changed({ key: path.join(".") }); } });
  el.classList.add("ed-pop-field");
  return el;
};
/** A newly filled detail shows up somewhere sensible. */
const placeIfNew = (key) => { if (itemValue(key) && !placeOf(key)) setPlace(key, key === "email" || !BASIC_KEYS.includes(key) ? "links" : "lines"); };

/**
 * The ⋯ menu lists what visitors see in it, nothing else; it's made when
 * missing, so a detail can be dragged into it. Adding is the + beside it; hidden details in View → Hidden.
 */
function ensureMoreMenu(details) {
  let more = details.querySelector(".profile-more");
  if (!more) {
    let actions = details.querySelector(".profile-actions");
    if (!actions) details.appendChild((actions = h("div.profile-actions")));
    let links = actions.querySelector(".profile-links");
    if (!links) actions.appendChild((links = h("nav.profile-links", { "aria-label": "Profiles" })));
    more = dropdown({ button: h("button.profile-link", { type: "button", title: "More" }, svgIcon(ICONS.more)), label: "More", className: ".profile-more", items: [] });
    links.appendChild(more);
  }
  const menu = more.querySelector(".account-menu");
  if (!menu.querySelector(".account-item")) menu.append(h("p.ed-menu-note", "Empty, so visitors don't see it. Drag a detail here to put it in this menu."));
}

/** One detail: its value; Hide (or where to show it, when hidden); Delete. */
function itemBox(anchor, key) {
  let fields;
  let remove = null;
  if (ACTION_KEYS[key]) {
    fields = [];
  } else if (key === "location") {
    const loc = (k) => boxField(["basics", "location", k], k, LOCATION_FIELDS, () => placeIfNew("location"));
    const street = contactValues(ed.resume, ["address"]).address;
    fields = [h("div.ed-pop-row", loc("city"), loc("region"), loc("countryCode")),
      // this site never shows it, but other sites and some resume themes do
      street ? [h("div.ed-pop-row", loc("address"), loc("postalCode")), whoSees("address", { label: `Who can see your ${CONTACT_NAMES.address}` })] : null].flat().filter(Boolean);
    remove = () => { if (ed.resume.basics) delete ed.resume.basics.location; };
  } else if (BASIC_KEYS.includes(key)) {
    const value = boxField(["basics", key], key, BASICS_FIELDS, () => placeIfNew(key));
    const seen = key === "email" || key === "phone" ? whoSees(key) : null;
    if (seen) value.addEventListener("change", seen.follow);
    fields = [value, seen].filter(Boolean);
    remove = () => setPath(ed.resume, ["basics", key], "");
  } else {
    const i = profiles().findIndex((p) => lower(p.network) === key);
    if (i < 0) return;
    const p = profiles()[i];
    const input = (attrs, value, onSave) => {
      const el = h("input.ed-strip-input", { ...attrs, size: 1 });
      el.value = value || "";
      el.addEventListener("change", () => onSave(el.value.trim(), el));
      return h("label.ed-strip-field.ed-pop-field", h("span.ed-strip-label", attrs["aria-label"]), el);
    };
    const update = (patch) => {
      const next = profiles().slice();
      next[i] = { ...next[i], ...patch };
      ed.resume.basics.profiles = next;
    };
    fields = [
      input({ type: "url", "aria-label": "Address", placeholder: "https://…", spellcheck: "false" }, p.url, (v, el) => {
        const err = validateField("url", v);
        el.setAttribute("aria-invalid", err ? "true" : "false");
        if (err) return toast(err, "error");
        update({ url: v });
        changed();
      }),
      input({ type: "text", "aria-label": "Name (picks the icon)", placeholder: "LinkedIn, GitHub…" }, p.network, (v) => {
        if (!v) return;
        const place = placeOf(key);
        const index = place ? placeList(place).indexOf(key) : -1;
        update({ network: v });
        setPlace(key, "");
        if (place) setPlace(lower(v), place, index);
        changed();
      }),
    ];
    remove = () => {
      const next = profiles().slice();
      next.splice(i, 1);
      ed.resume.basics.profiles = next;
    };
  }
  const place = placeOf(key);
  const filled = !!itemValue(key);
  return editPopover(anchor, {
    title: itemName(key),
    fields,
    note: place ? `Shown as ${PLACE_NAMES[place]}. Drag it to move it.` : filled ? `Hidden. ${afterHiding(key)} View → Hidden shows it again.` : "",
    actions: [
      place ? { label: "Hide", icon: "eyeOff", onclick: () => { setPlace(key, ""); changed(); toast(`${itemName(key)} hidden. ${afterHiding(key)}`); } } : null,
      filled && remove ? { label: "Delete", icon: "trash", danger: true, onclick: () => { remove(); setPlace(key, ""); changed(); } } : null,
    ],
  });
}

/** Paste a link: its name and icon come from the address. */
function addLinkBox(anchor) {
  const url = h("input.ed-strip-input", { type: "url", placeholder: "linkedin.com/in/…", "aria-label": "Link", spellcheck: "false", size: 1 });
  const add = () => {
    let u = url.value.trim();
    if (!u) return false;
    if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
    const err = validateField("url", u);
    url.setAttribute("aria-invalid", err ? "true" : "false");
    if (err) return toast(err, "error"), false;
    const host = new URL(u).hostname.replace(/^www\./, "");
    let network = KNOWN_NETWORKS[host] || host.split(".")[0].replace(/^./, (c) => c.toUpperCase());
    if (profiles().some((p) => lower(p.network) === lower(network))) network = `${network} ${profiles().length + 1}`;
    ed.resume.basics ||= {};
    ed.resume.basics.profiles = [...profiles(), { network, url: u }];
    setPlace(lower(network), "links");
    changed();
    return true;
  };
  url.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (add()) pop.close();
  });
  const pop = editPopover(anchor, {
    title: "Add a link",
    fields: h("label.ed-strip-field.ed-pop-field", h("span.ed-strip-label", "Address"), url),
    note: "LinkedIn, GitHub, X and others get their own icon. It's added as a button; drag it anywhere.",
    actions: [{ label: "Add", icon: "plus", onclick: () => add() }],
  });
}

/* Drag a detail to reorder it, or to move it between the buttons, the lines
   and the ⋯ menu. Mouse: drag. Touch: press and hold, then drag. */
let dragEndedAt = 0;
function enableContactDrag(details) {
  let st = null;
  const zoneOf = (el) => (el.closest(".account-menu") ? "menu" : el.closest(".profile-facts") ? "lines" : "links");
  const clear = () => details.querySelectorAll(".ed-drop-before, .ed-drop-after, .ed-drop-into").forEach((x) => x.classList.remove("ed-drop-before", "ed-drop-after", "ed-drop-into"));
  const target = (x, y) => {
    const el = document.elementFromPoint(x, y);
    if (!el || !details.contains(el)) return null;
    const item = el.closest("[data-contact]");
    if (item && item !== st.el) {
      const zone = zoneOf(item);
      const r = item.getBoundingClientRect();
      const after = zone === "menu" ? y > r.top + r.height / 2 : x > r.left + r.width / 2;
      return { zone, key: item.dataset.contact, after, el: item };
    }
    const more = el.closest(".profile-more");
    if (more) return { zone: "menu", el: more };
    const facts = el.closest(".profile-facts");
    if (facts) return { zone: "lines", el: facts };
    const links = el.closest(".profile-links, .profile-actions");
    if (links) return { zone: "links", el: details.querySelector(".profile-links") || links };
    return null;
  };
  const begin = () => {
    st.active = true;
    const r = st.el.getBoundingClientRect();
    st.dx = st.x - r.left;
    st.dy = st.y - r.top;
    st.ghost = st.el.cloneNode(true);
    st.ghost.classList.add("ed-drag-ghost");
    Object.assign(st.ghost.style, { width: `${r.width}px`, height: `${r.height}px`, left: `${r.left}px`, top: `${r.top}px` });
    document.body.appendChild(st.ghost);
    st.el.classList.add("is-drag-source");
    document.body.classList.add("ed-dragging");
    // an empty spot for lines, so there's somewhere to drop one
    if (!details.querySelector(".profile-facts")) {
      const ul = h("ul.profile-facts.ed-drop-empty", { role: "list" }, h("li", "Drop here for a line under your name"));
      (details.querySelector(".profile-actions") || details.lastChild).before(ul);
    }
    navigator.vibrate?.(10);
  };
  const end = (commit) => {
    if (!st) return;
    const s = st;
    st = null;
    clearTimeout(s.timer);
    removeEventListener("pointermove", onMove);
    removeEventListener("pointerup", onUp);
    removeEventListener("pointercancel", onCancel);
    removeEventListener("touchmove", noScroll);
    if (!s.active) return;
    dragEndedAt = Date.now();
    s.ghost.remove();
    s.el.classList.remove("is-drag-source");
    document.body.classList.remove("ed-dragging");
    details.querySelector(".ed-drop-empty")?.remove();
    clear();
    const t = commit && s.target;
    if (!t) return;
    const key = s.el.dataset.contact;
    let index = -1;
    if (t.key) {
      const list = placeList(t.zone).filter((k) => k !== key);
      const i = list.indexOf(t.key);
      if (i >= 0) index = i + (t.after ? 1 : 0);
    }
    setPlace(key, t.zone, index);
    changed();
  };
  const onMove = (e) => {
    if (!st) return;
    if (!st.active) {
      const far = Math.hypot(e.clientX - st.x, e.clientY - st.y) > 6;
      if (st.touch) { if (far) end(false); return; } // moved before the hold: it's a scroll
      if (!far) return;
      begin();
    }
    st.ghost.style.left = `${e.clientX - st.dx}px`;
    st.ghost.style.top = `${e.clientY - st.dy}px`;
    clear();
    st.target = target(e.clientX, e.clientY);
    if (st.target?.key) st.target.el.classList.add(st.target.after ? "ed-drop-after" : "ed-drop-before");
    else st.target?.el.classList.add("ed-drop-into");
  };
  const onUp = () => end(true);
  const onCancel = () => end(false);
  const noScroll = (e) => st?.active && e.preventDefault();
  details.addEventListener("pointerdown", (e) => {
    const el = e.target.closest("[data-contact]");
    if (!el || e.button > 0) return;
    st = { el, x: e.clientX, y: e.clientY, touch: e.pointerType === "touch", active: false };
    if (st.touch) st.timer = setTimeout(() => st && !st.active && begin(), 380);
    addEventListener("pointermove", onMove);
    addEventListener("pointerup", onUp);
    addEventListener("pointercancel", onCancel);
    addEventListener("touchmove", noScroll, { passive: false });
  });
  details.addEventListener("contextmenu", (e) => e.target.closest("[data-contact]") && e.preventDefault());
  details.addEventListener("dragstart", (e) => e.target.closest?.("[data-contact]") && e.preventDefault());
}

function decorateProfile() {
  const { vm } = api.state;
  for (const section of document.querySelectorAll("#view section.section[data-section]")) {
    const key = section.dataset.section;
    section.classList.add("ed-section");
    const addBtn = addItemButton(key);
    if (addBtn) section.append(addBtn);
    if (key === "contact" && !section.querySelector(".contact-message")) {
      section.querySelector(".section-title")?.after(h("p.contact-message", { dataset: { path: "@text.contact_message" } }));
    }
    inlinePaths(section);
    const selector = ITEM_SELECTOR[key];
    if (!selector) continue;
    const list = vm[key] || [];
    section.querySelectorAll(selector).forEach((card, i) => {
      const item = list[i];
      const index = resumeIndex(key, item);
      card.classList.add("ed-card");
      if (key === "projects") {
        // A project is edited on its own page; here it only offers the way there
        card.addEventListener("click", (e) => {
          if (e.target.closest(".ed-tool")) return;
          e.preventDefault();
          editProject(item);
        });
        card.appendChild(h("div.ed-tools", editIcon(`Edit ${item?.name || "project"} on its page`, () => editProject(item))));
      } else if (index < 0) {
        card.dataset.source = "repo"; // the "Languages on GitHub" group: settings in Customize
      } else {
        inlineItem(card, key, index);
        const shownKeys = shownFields(card);
        const strip = fieldStrip([key, index], SPEC[key].fields, shownKeys, { skip: ["highlights"] });
        if (strip) card.appendChild(strip);
      }
    });
  }

}

// ---------- typing on the page ----------

const toPath = (s) => s.split(".").map((p) => (/^\d+$/.test(p) ? Number(p) : p));

/**
 * Elements with data-path: "basics.name" is a resume path, "@text.tagline" a
 * settings path. `root` may itself carry the attribute.
 */
function inlinePaths(root, placeholder = "") {
  if (!root) return;
  const els = root.matches?.("[data-path]") ? [root] : [...root.querySelectorAll("[data-path]")];
  for (const el of els) {
    const raw = el.dataset.path;
    const isCfg = raw.startsWith("@");
    const path = toPath(isCfg ? raw.slice(1) : raw);
    editInPlace(el, {
      multiline: el.dataset.multiline === "1",
      placeholder: placeholder || el.dataset.placeholder || PATH_HINTS[raw] || el.textContent.trim() || "Type here",
      read: () => (isCfg ? getPath(cfg(), path) : getPath(ed.resume, path)) ?? "",
      write: (v) => {
        if (isCfg) setCfg(path, v || undefined);
        else setPath(ed.resume, path, v);
        changed();
      },
    });
  }
}

const PATH_HINTS = { "basics.name": "Your name", "basics.label": "What you do", "basics.summary": "A few sentences about you and your work. Markdown works.", "@text.contact_message": "A line inviting people to get in touch (optional)" };

const FIELD_HINTS = { position: "Job title", name: "Name", company: "Company", organization: "Organization", summary: "A short summary", institution: "School", title: "Title", awarder: "Awarded by", issuer: "Issuer", publisher: "Publisher", language: "Language", fluency: "Fluency" };

/** Highlights: × on each (as you point at it), and "Add highlight" after the list. */
function highlightControls(card, key, index, base) {
  if (!SPEC[key]?.fields.some(([k]) => k === "highlights") || card.querySelector(".ed-add-line")) return;
  const path = [key, index, "highlights"];
  const list = () => (Array.isArray(getPath(ed.resume, path)) ? getPath(ed.resume, path) : []);
  const els = [...card.querySelectorAll('[data-field^="highlights."]:not([data-source])')];
  for (const el of els) {
    const i = Number(el.dataset.field.split(".")[1]);
    el.closest("li")?.appendChild(h("button.ed-line-x", {
      type: "button", "aria-label": "Remove this highlight", title: "Remove",
      onclick: (e) => {
        e.stopPropagation();
        const next = list().slice();
        next.splice(i, 1);
        setPath(ed.resume, path, next.length ? next : undefined);
        changed();
      },
    }, svgIcon(ICONS.close)));
  }
  const add = h("button.ed-add-line", {
    type: "button", onclick: () => {
      setPath(ed.resume, path, [...list(), ""]);
      changed();
      focusLater(`${base} [data-field="highlights.${list().length - 1}"]`);
    },
  }, svgIcon(ICONS.plus), "Add highlight");
  const ul = els[0]?.closest("ul");
  if (ul) ul.after(add);
  else {
    // None yet: the project page has a (hidden) block for them; cards get the button at the end
    const block = card.querySelector(".project-highlights");
    if (block) {
      block.hidden = false;
      block.appendChild(add);
    } else card.appendChild(add);
  }
}

/** Fields already editable where they're shown (so the strip leaves them out). */
function shownFields(root) {
  const keys = new Set();
  for (const el of root.querySelectorAll("[data-field]:not([data-source])")) keys.add(el.dataset.field.split(".")[0]);
  for (const el of root.querySelectorAll("[data-dates]:not([data-source])")) el.dataset.dates.split(",").forEach((k) => keys.add(k));
  for (const el of root.querySelectorAll("[data-list]:not([data-source])")) keys.add(el.dataset.list);
  return keys;
}

/** The fields of one resume item (data-field="position", "highlights.2", …). */
function inlineItem(card, key, index, base = `#view section[data-section="${key}"] [data-ed-index="${index}"]`) {
  card.dataset.edIndex = String(index);
  highlightControls(card, key, index, base);
  for (const el of card.querySelectorAll("[data-dates]:not([data-source])")) inlineDates(el, [key, index], el.dataset.dates.split(","));
  for (const el of card.querySelectorAll("[data-list]:not([data-source])")) {
    const chips = chipList([key, index, el.dataset.list], { label: "", placeholder: "Add…" });
    chips.dataset.list = el.dataset.list;
    el.replaceWith(chips);
  }
  for (const el of card.querySelectorAll("[data-field]:not([data-source])")) {
    const field = toPath(el.dataset.field);
    const path = [key, index, ...field];
    const isHighlight = field[0] === "highlights" && typeof field[1] === "number";
    const i = field[1];
    editInPlace(el, {
      placeholder: isHighlight ? "A highlight" : FIELD_HINTS[field[0]] || "Type here",
      multiline: field[0] === "summary" || field[0] === "description",
      read: () => getPath(ed.resume, path) ?? "",
      write: (v) => {
        setPath(ed.resume, path, v);
        changed();
      },
      // Enter in a highlight starts the next one; Backspace in an empty one removes it
      onEnter: isHighlight ? () => {
        const list = getPath(ed.resume, [key, index, "highlights"]);
        list.splice(i + 1, 0, "");
        changed();
        focusLater(`${base} [data-field="highlights.${i + 1}"]`);
      } : null,
      onRemoveEmpty: isHighlight ? () => {
        const list = getPath(ed.resume, [key, index, "highlights"]);
        list.splice(i, 1);
        changed();
        if (i > 0) focusLater(`${base} [data-field="highlights.${i - 1}"]`);
      } : null,
    });
  }
}

/** "+ Add language" at the end of a section: where you look for it, and where it goes. */
function addItemButton(key) {
  const add = key === "projects" ? addProject : SPEC[key] ? () => addItem(key) : null;
  if (!add) return null;
  return h("button.btn.btn-ghost.ed-add-item", { type: "button", onclick: add }, svgIcon(ICONS.plus), `Add ${key === "projects" ? "a project" : noun(key)}`);
}

function toggleSection(key, hide) {
  const set = new Set(cfg().sections.hide);
  if (hide) set.add(key);
  else set.delete(key);
  setCfg(["sections", "hide"], [...set]);
  changed();
  toast(hide ? `${SPEC[key]?.label || cap(key)} hidden. ${STILL_PUBLIC} View → Hidden shows it again.` : "Section shown.");
}

function decorateProject(slug) {
  const p = api.state.vm.projects.find((x) => x.slug === slug);
  if (!p) return;
  const page = document.querySelector("#view .project-page");
  if (!page) return;
  const index = p.fromResume === false ? -1 : p.order;
  if (index < 0) {
    // Only on GitHub: shown locked, with the two ways to take it over
    page.querySelector(".project-hero-title")?.setAttribute("data-source", "repo");
    addPageAction("Add to my resume", "plus", () => adoptRepoProject(p));
    addPageAction("Hide this repo", "eyeOff", () => {
      setCfg(["projects", "exclude"], [...new Set([...cfg().projects.exclude, p.name])]);
      changed();
      navigate(`${api.state.base}/edit#projects`);
      toast(`"${p.name}" is hidden. View → Hidden shows it again.`);
    });
  } else {
    ed.projectIndex = index; // a rename changes the URL: followRenamedProject keeps us on it
    inlineItem(page, "projects", index, "#view .project-page");
    const strip = fieldStrip(["projects", index], SPEC.projects.fields, shownFields(page), { skip: ["image", "highlights"] });
    if (strip && !page.querySelector(":scope > .ed-strip")) page.querySelector(".project-hero")?.after(strip);
    addPageAction("Delete project", "trash", () => {
      ed.resume.projects.splice(index, 1);
      ed.projectIndex = null;
      changed();
      navigate(`${api.state.base}/edit#projects`);
      toast(`Project deleted. ${tip("undo", "Undo")} brings it back.`);
    }, "ghost");
  }
  const draw = () => {
    if (!editing) return;
    ui?.pageTools(imageTools(page, index, p), repoTools(p));
  };
  draw();
  // The README loads after the page: redraw what depends on it once it's there
  if (!page.dataset.edReadmeWatch) {
    page.dataset.edReadmeWatch = "1";
    page.addEventListener("mz:readme", draw);
  }
  if (p.repo && canEditReadme(p)) resumeReadmeEdit(p, () => api.rerender(ed.resume));
}

/** Turns one thing from a project's GitHub repo off (or back on) for this portfolio. */
function toggleRepoThing(p, kind, value = "") {
  const key = repoHideKey(p.repo.name, kind, value);
  const now = cfg().projects.hideFromRepos;
  setCfg(["projects", "hideFromRepos"], now.includes(key) ? now.filter((k) => k !== key) : [...now, key]);
  changed();
}

const repoIsHidden = (p, kind, value = "") => cfg().projects.hideFromRepos.includes(repoHideKey(p.repo.name, kind, value));

/**
 * Project → From GitHub: what the project shows from its repo (the description,
 * the README text, the language, every keyword), each turned on or off from one
 * menu; and the README itself, when it's yours to edit.
 */
function repoTools(p) {
  if (!p.repo) return null;
  const things = [
    p.sources?.description === "repo" || repoIsHidden(p, "description") ? ["description", "", "Repo description"] : null,
    p.readme || repoIsHidden(p, "readme") ? ["readme", "", "README text"] : null,
    p.repoLanguage ? ["language", "", `Language: ${p.repoLanguage}`] : null,
    ...(p.repoKeywords || []).filter((k) => k !== p.repoLanguage).map((k) => ["keyword", k, k]),
  ].filter(Boolean);
  const on = things.filter(([kind, value]) => !repoIsHidden(p, kind, value)).length;
  const group = rbGroup("From GitHub",
    things.length ? rbMenu("github", `From GitHub (${on} of ${things.length})`, things.map(([kind, value, label]) => ({
      label, icon: repoIsHidden(p, kind, value) ? "eyeOff" : "eye", extra: repoIsHidden(p, kind, value) ? "off" : "on", onclick: () => toggleRepoThing(p, kind, value),
    })), { title: `What this page shows from ${p.repo.owner}/${p.repo.name}`, head: "Click to show or hide it on your portfolio" }) : null,
    canEditReadme(p) ? rbButton("pencil", "Edit README", () => openReadmeEditor(p, { onSaved: () => api.rerender(ed.resume) }), { keep: false, title: `Edit the README of ${p.repo.owner}/${p.repo.name}` }) : null);
  group.dataset.tools = "repo";
  return group.querySelector(".ed-doc-btn") ? group : null;
}

/**
 * Project → Images: the page's own slider, where a click picks an image (the
 * first is the cover) and the ribbon moves, replaces or removes it. Adding one is
 * the button under them. Images taken from the README can be hidden or shown again.
 */
let pickedImage = 0;
function imageTools(page, index, p) {
  const slot = page.querySelector(".project-gallery-slot");
  const sliderSlot = page.querySelector(".project-slider-slot");
  if (!slot || !sliderSlot) return null;
  const item = () => ed.resume.projects?.[index] || {};
  const own = () => [...new Set([item().image, ...(Array.isArray(item().images) ? item().images : [])].filter(Boolean))];
  const store = (list) => {
    setPath(ed.resume, ["projects", index, "image"], list[0] || undefined);
    setPath(ed.resume, ["projects", index, "images"], list.length > 1 ? list.slice(1) : undefined);
    changed();
  };
  const mine = index >= 0 ? own() : [];
  const readme = !mine.length && p.repo ? (p.readmeImages || []) : [];
  const images = mine.length ? mine : readme;
  const slider = images.length ? buildSlider(images, p.name, { source: mine.length ? null : "readme" }) : null;
  sliderSlot.replaceChildren(...(slider ? [slider] : []));
  const slides = [...(slider?.querySelectorAll(".slide") || [])];
  const group = rbGroup("Images");
  group.dataset.tools = "images";
  const isOff = (src) => !mine.length && repoIsHidden(p, "image", src);

  const replace = (i) => imageItems(slides[i], {
    kind: `project-${index}-${i + 1}`, current: "", dropOn: null, linkTitle: "Replace with a link",
    uploadLabel: "Replace with an upload…", linkLabel: "Replace with a link…",
    onSet: (v) => { const l = own(); l[i] = v; store(l); },
  });
  const moveTo = (i, j) => {
    const l = own();
    l.splice(j, 0, ...l.splice(i, 1));
    pickedImage = j;
    store(l);
  };
  const draw = () => {
    pickedImage = Math.max(0, Math.min(pickedImage, images.length - 1));
    const i = pickedImage;
    slides.forEach((s, k) => s.classList.toggle("is-picked", k === i && images.length > 1));
    const b = (icon, label, onclick, o = {}) => rbButton(icon, label, onclick, { keep: false, ...o });
    const which = `image ${i + 1} of ${images.length}`;
    group.querySelector(".ed-rb-items").replaceChildren(...[
      ...(mine.length ? [
        rbMenu("camera", images.length > 1 ? `Image ${i + 1}` : "Image", (btn) => replace(i)(btn), { title: `Replace ${which}` }),
        i > 0 ? b("star", "Make it the cover", () => moveTo(i, 0), { title: `Make ${which} the cover` }) : null,
        images.length > 1 ? Object.assign(b("arrowLeft", "Move earlier", () => moveTo(i, i - 1), { cls: ".is-mini", title: `Move ${which} earlier` }), { disabled: i === 0 }) : null,
        images.length > 1 ? Object.assign(b("arrowRight", "Move later", () => moveTo(i, i + 1), { cls: ".is-mini", title: `Move ${which} later` }), { disabled: i === images.length - 1 }) : null,
        b("trash", "Remove image", () => { const l = own(); l.splice(i, 1); store(l); }, { cls: ".is-mini.is-danger", title: `Remove ${which}` }),
      ] : images.length ? [
        b(isOff(images[i]) ? "eye" : "eyeOff", `${isOff(images[i]) ? "Show" : "Hide"} image ${i + 1}`, () => toggleRepoThing(p, "image", images[i]), { title: `${isOff(images[i]) ? "Show" : "Hide"} ${which} from the README` }),
      ] : []),
    ].filter(Boolean));
  };
  slides.forEach((fig, i) => {
    fig.classList.add("ed-slide");
    if (mine.length) imageItems(fig, { kind: `project-${index}-${i + 1}`, current: "", onSet: (v) => { const l = own(); l[i] = v; store(l); } }); // a file dropped on it replaces it
    if (mine.length && i === 0) fig.appendChild(h("span.ed-slide-badge", "Cover"));
    if (isOff(images[i])) {
      fig.classList.add("is-off");
      fig.appendChild(h("span.ed-slide-badge", "Hidden"));
    }
    // while editing, a click picks the image instead of opening it full size
    fig.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      pickedImage = i;
      draw();
      ui?.selectTab("page");
    }, true);
  });
  draw();
  slot.replaceChildren(...(index < 0 ? [] : [h("div.ed-image-add", imageMenu(imageItems(slot, {
    kind: `project-${index}-${mine.length + 1}`, current: "", linkTitle: "Add an image from a link",
    onSet: (v) => { if (!v) return; pickedImage = own().length; store([...own(), v]); },
  }), { label: "Add an image", text: readme.length ? "Add your own image (replaces the README's)" : "Add image" }))]));
  return group.querySelector(".ed-doc-btn") ? group : null;
}

/** Copies a GitHub-only project into the resume, so all of it can be edited. */
function adoptRepoProject(p) {
  if (!Array.isArray(ed.resume.projects)) ed.resume.projects = [];
  ed.resume.projects.push(prune({ name: p.name, description: p.description, url: p.github || p.url, keywords: p.keywords?.length ? p.keywords : undefined }));
  ed.projectIndex = ed.resume.projects.length - 1;
  changed();
  toast(`"${p.name}" is now in your resume. Edit it right here.`);
}

/** The post list, or one series of it (where a new post has no place: it goes in the list). */
function decorateBlog(list) {
  if (editKind() !== "own") return;
  // A new post is written right here, in place of the list
  const writeNew = () => mountPostEditor(document.querySelector("#view .blog-results")?.parentElement, null);
  // the blog's own "+": above the list, where the new post will show
  if (list) document.querySelector("#view .blog-results")?.before(h("button.btn.btn-ghost.ed-add-item.ed-new-post", { type: "button", onclick: writeNew }, svgIcon(ICONS.plus), "New post"));
  if (list && ed.newPost) {
    ed.newPost = false;
    writeNew();
  }
  const results = document.querySelector(".blog-results");
  const mark = () => results?.querySelectorAll(".post-card").forEach((card) => {
    if (card.querySelector(".ed-tools")) return;
    // the card's own slug: its first link may be its series ("Part 2 of 3"), not the post
    const slug = card.dataset.slug || decodeURIComponent(card.querySelector(".post-title a")?.getAttribute("href")?.split("/").pop() || "");
    const post = api.state.vm.posts.find((x) => x.slug === slug);
    // A post is edited on its own page: the card only offers the way there
    if (post) {
      card.classList.add("ed-card");
      card.appendChild(h("div.ed-tools", editIcon(`Edit ${post.title} on its page`, () => editPost(post))));
    }
  });
  mark();
  if (results && !results.dataset.edObserved) {
    results.dataset.edObserved = "1";
    new MutationObserver(() => editing && mark()).observe(results, { childList: true });
  }
}

/** On a post's own page, the post itself becomes its editor. */
function decoratePost(slug) {
  if (editKind() !== "own") return;
  const post = api.state.vm.posts.find((x) => x.slug === slug);
  const article = document.querySelector("#view .post-detail");
  if (post && article && !article.classList.contains("ed-post-editing")) mountPostEditor(article, post);
}

/** Turns `target` into the post itself, edited in place (a new post when `post` is null). */
async function mountPostEditor(target, post) {
  if (!target) return;
  const base = api.state.base;
  let stored = null;
  try {
    if (post) {
      if (!ed.posts) await loadPosts();
      stored = ed.posts.find((p) => p.gistId === post.id) || ed.posts.find((p) => p.title === post.title) || null;
    }
  } catch (e) {
    toast(e.message, "error");
    return;
  }
  // the post opens in its own window (like the resume); the page stays behind it
  editPostOnPage(target, stored, {
    // ‹ leaves the post, back to the blog (still editing the portfolio); × stops editing
    onClose: () => navigate(`${base}/blog/edit`),
    onExit: () => closeEditing(),
    // A new or renamed post has a new address: load it fresh there
    onSaved: (p) => {
      if (!post || p.slug !== post.slug) location.assign(`${base}/blog/${encodeURIComponent(p.slug)}/edit`);
    },
    onDeleted: () => location.assign(`${base}/blog/edit`),
  });
}

/** Index of a view-model item in the draft resume (same object), or -1. */
function resumeIndex(key, item) {
  if (!item) return -1;
  const list = ed.resume[key];
  if (!Array.isArray(list)) return -1;
  if (key === "projects") return item.fromResume === false ? -1 : (item.order ?? -1);
  if (key === "skills") return item.fromGithub ? -1 : (item.index ?? list.findIndex((s) => s && s.name === item.name));
  return list.indexOf(item);
}

/** One of the page's own actions: a button in the ribbon's Project tab. */
function addPageAction(label, icon, onclick) {
  ui?.action(label, icon, onclick);
}

function addAbout() {
  ed.resume.basics ||= {};
  ed.resume.basics.summary = "A few sentences about you and your work.";
  changed();
  focusLater('#view section[data-section="about"] [data-path]');
}

function addItem(key) {
  const sample = templateResume()[key]?.[0];
  if (!Array.isArray(ed.resume[key])) ed.resume[key] = [];
  // Start empty: the form shows the placeholders, nothing fake gets published
  ed.resume[key].push(sample ? Object.fromEntries(Object.keys(sample).map((k) => [k, Array.isArray(sample[k]) ? [] : ""])) : {});
  const index = ed.resume[key].length - 1;
  const hidden = cfg().sections.hide;
  if (hidden.includes(key)) setCfg(["sections", "hide"], hidden.filter((k) => k !== key));
  changed();
  // Straight to typing its first field on the page
  focusLater(`#view section[data-section="${key}"] [data-ed-index="${index}"] [data-field]`);
}

// ---------- projects: edited on their own page ----------

function editProject(p) {
  if (!p) return;
  const sub = parsePath().sub;
  if (sub?.name === "project" && sub.param === p.slug) return;
  ed.projectIndex = p.fromResume === false ? null : p.order;
  navigate(`${api.state.base}/project/${encodeURIComponent(p.slug)}/edit`);
}

function addProject() {
  if (!Array.isArray(ed.resume.projects)) ed.resume.projects = [];
  const names = new Set(ed.resume.projects.map((p) => p?.name));
  let name = "New project";
  for (let n = 2; names.has(name); n++) name = `New project ${n}`;
  ed.resume.projects.push({ name });
  const index = ed.resume.projects.length - 1;
  const hidden = cfg().sections.hide;
  if (hidden.includes("projects")) setCfg(["sections", "hide"], hidden.filter((k) => k !== "projects"));
  changed();
  // Once the page shows it, go to its own page to fill it in
  setTimeout(() => {
    const p = api.state.vm.projects.find((x) => x.fromResume !== false && x.order === index);
    if (p) editProject(p);
  }, 450);
}

/** Goes to the post's own page in edit mode, where its editor opens. */
function editPost(post) {
  const sub = parsePath().sub;
  if (sub?.name === "post" && sub.param === post.slug) return;
  navigate(`${api.state.base}/blog/${encodeURIComponent(post.slug)}/edit`);
}

// ============================================================================
// TOOLBAR + BOTTOM BAR
// ============================================================================

function mountUi(kind) {
  leaveUi();
  document.body.classList.add("is-editing");
  tools = createPageTools({
    spec: (key) => SPEC[key] || null,
    items: (key) => (Array.isArray(ed.resume[key]) ? ed.resume[key] : []),
    label: (key) => SPEC[key]?.label || cap(key),
    order: () => cfg().sections.order,
    setOrder: (order) => { setCfg(["sections", "order"], order); changed(); },
    hide: (key) => toggleSection(key, true),
    changed, say: (text) => toast(text),
  });
  ui = mountSiteWindow({
    tools,
    own: kind === "own",
    site: () => ({ base: api.state.base, page: api.state.page || "", vm: api.state.vm, cfg: cfg() }),
    go: (href) => navigate(href),
    do: {
      undo, redo, publish, done: exitEdit, ai: AI_ENABLED ? openAiEdit : null, settings: openSettings, resume: goToResumeEditor,
      addSection: addSectionFromRibbon, addProject, addTab, newPost,
      saveDraft: saveDraftToAccount, download: () => downloadFile("resume.json", json(), "application/json"),
      discard: discardChanges, changes: showChanges, shortcuts: () => openShortcuts(),
    },
    sections: [{ key: "about", label: "About" }, ...SECTIONS.map((x) => ({ key: x.key, label: x.label }))],
  });
  bindControls({ saveBtn: ui.saveBtn, statusEl: ui.statusEl, undoBtn: ui.undoBtn, redoBtn: ui.redoBtn });
  if (!ed.user) ui.saveBtn.textContent = "Sign in to publish";
}

const json = () => `${JSON.stringify(exportFile(prune(ed.resume)), null, 2)}\n`;

async function discardChanges() {
  const choice = await choiceDialog("Discard your changes?",
    h("p", ed.base ? "Your portfolio goes back to the published version." : "Your portfolio goes back to empty."),
    [["cancel", "Keep editing"], ["discard", "Discard", "primary"]]);
  if (choice !== "discard") return;
  ed.resume = structuredClone(ed.base || {});
  changed();
  try {
    await clearRemoteDraft();
  } catch {
    /* none saved */
  }
}

// ============================================================================
// DRAFT IN YOUR ACCOUNT — so you can continue on another device. GitHub: a
// secret gist (unlisted, never shown on the portfolio). Google: the app's
// hidden Drive folder. Neither touches the published portfolio.
// ============================================================================

async function saveDraftToAccount() {
  if (!ed.user) return openSignIn();
  const content = `${JSON.stringify({ savedAt: new Date().toISOString(), gistId: ed.source?.id || null, updatedAt: ed.source?.updatedAt || null, resume: ed.resume }, null, 2)}
`;
  try {
    const backend = await liveStorage();
    await backend.saveDraft(content);
    toast(`Draft saved to ${backend.draftLabel || backend.label}. Open edit mode on any device to continue.`);
  } catch (e) {
    toast(e.message, "error");
  }
}

async function loadRemoteDraft() {
  const backend = storage();
  if (!backend) return null;
  const found = await backend.loadDraft();
  const data = JSON.parse(found?.text || "null");
  return data?.resume ? data : null;
}

async function clearRemoteDraft() {
  await storage()?.clearDraft();
}

// ============================================================================
// KEYBOARD
// ============================================================================

function onKeydown(e) {
  if (!editing || document.querySelector("dialog[open]")) return;
  const typing = inText(e.target);
  const id = shortcutFor(e, ["save", "publish", "undo", "redo", "help", "ribbon", "rename"]);
  if (!id) return;
  // in a field, undo and redo are the field's own; F2 only renames from outside text
  if ((id === "undo" || id === "redo" || id === "rename") && typing) return;
  if (id === "help" && e.key === "?" && (typing || !singleKeysOn())) return;
  e.preventDefault();
  if (id === "save") saveDraftKey();
  else if (id === "publish") publish();
  else if (id === "undo") undo();
  else if (id === "redo") redo();
  else if (id === "help") openShortcuts();
  else if (id === "ribbon") ui?.win.toggleRibbon();
  else if (id === "rename") document.querySelector('#app .tabs a.tab[aria-current="page"]')?.dispatchEvent(new KeyboardEvent("keydown", { key: "F2" }));
}

/** Ctrl+S: the draft is always kept in this browser; signed in, it's saved to your account too. */
function saveDraftKey() {
  if (ed.user && editKind() === "own") return saveDraftToAccount();
  toast(ed.user ? "Your changes are kept in this browser. Publish (Ctrl+Enter) to put them live." : "Your changes are kept in this browser. Sign in to save them to your account or publish.");
}

/** The shortcuts window, with the editor you're in first. */
const openShortcuts = () => showKeys((api.state.page || "").startsWith("tab:") ? "tab" : "portfolio");

/**
 * Publish. A linked account that publishes to Google Drive needs a fresh
 * Google token (it lasts an hour): renewed first, from this click, so the
 * small renewal window isn't blocked as a pop-up.
 */
async function publish() {
  if (!ed.user) return openSignIn();
  const a = session()?.account;
  if (a && a.prefs.publishTo !== "github" && !getGoogleToken()) await renewGoogleToken({ hint: a.google.email });
  return save();
}

/** /edit: your own portfolio in edit mode, or a preview with every section when signed out. */
export async function routeEdit(go, target) {
  const edit = target === "resume" ? "/resume/edit" : "/edit";
  const s = session();
  postWanted = target === "post"; // signed out, there's no blog to write in: the editor opens to try
  if (s?.account || s?.provider === "github") prepare(); // while the portfolio itself loads
  if (s?.account) {
    go(`${myPortfolioPath()}${edit}`, { replace: true });
    return;
  }
  if (s?.provider === "github") {
    go(`${BASE_PATH}${encodeURIComponent(s.user.login)}${edit}`, { replace: true });
    return;
  }
  if (s?.provider === "google") {
    // Drive portfolios live at their folder's address: find it, or create it
    try {
      const backend = storage();
      const own = await backend.findResume(getResumeFilename());
      if (!own) {
        toast("Creating your portfolio in Google Drive…");
        const resume = { ...blankScaffold(), basics: { name: s.user.name || "" } };
        await backend.writeResume(null, `${JSON.stringify(prune(resume), null, 2)}\n`, getResumeFilename());
      }
      go(`${backend.homePath(own?.source)}${edit}`, { replace: true });
    } catch (e) {
      toast(e.message, "error");
      go(BASE_PATH, { replace: true });
    }
    return;
  }
  try {
    const draft = readDraft({ local: true });
    const resume = draft?.source?.type === "local" ? draft.resume : templateResume();
    sessionStorage.setItem("mz-preview-json", JSON.stringify(resume));
  } catch {
    /* storage full — the preview page explains */
  }
  go(`${BASE_PATH}preview/view${edit}`, { replace: true });
}
