// ============================================================================
// APP — routing, loading, and assembling the portfolio
// ============================================================================

import { resolveImage, isGistImage } from "./images.js";
import { templateResume } from "./template.js";
import { completeSignIn, isSignInReturn, openAccountSettings } from "./account.js";
import { h, svgIcon, safeUrl, traceSources, prefersReducedMotion, toast, showWorking, nextPaint } from "./utils.js";
import { ICONS } from "./icons.js";
import { debug } from "./log.js";
import { BASE_PATH, parsePath, rescueRedirect, interceptLinks, navigate, isEditUrl } from "./router.js";
import { repairSession } from "./github.js";
import { session } from "./storage.js";
import { initTheme, setOwnerDefault } from "./theme.js";
import { normalizeConfig, applyStyleConfig, resetStyleConfig, AI_ENABLED } from "./config.js";
import { collectPortfolioData, localDevPosts } from "./data.js";
import { postPath, seriesSlug, listQuery } from "./posts.js";
import { checkOnVisit } from "./subscriptions.js";
import { syncFollows } from "./follow-sync.js";
import { buildViewModel } from "./merge.js";
import {
  SECTION_BUILDERS,
  buildHeader,
  buildTabs,
  buildSectionNav,
  buildFooter,
  buildBlogList,
  buildBlogPost,
  buildProjectPage,
  buildPageBar,
  buildTabPage,
  setTagOptions,
  enrichProjectCovers,
} from "./components.js";
import { loadLanguageColors } from "./languages.js";
import { setupAnimations, teardownAnimations } from "./animations/index.js";
import { renderLanding } from "./views/landing.js";
import { setupEditing, afterRender, routeEdit, leaveEditing, setResumeTheme, isEditing, canEditResume, editResume, loadResumeViewer } from "./editing.js";
import { splitContact, joinContact } from "./contact.js";
import { renderPreviewEditor, getPreviewJson, analyzeResume } from "./views/preview.js";
import {
  showLoading,
  showNotFound,
  showRateLimited,
  showError,
  showInvalidResume,
  showEmpty,
  showOfflineBanner,
} from "./views/status.js";

// ============================================================================
// STATE
// ============================================================================

const state = {
  loadId: 0, // bumps on every navigation; stale async work checks it
  key: null, // "gh:user" | "gd:id" | "auto:user" | "preview"
  base: "", // "/<id>" or "/preview/view" — prefix for sub-page links
  vm: null,
  config: null,
  photo: "",
  banner: "",
  shell: null, // "profile" (banner + tabs) | "page" (slim bar, e.g. project pages)
  page: null, // which view is rendered inside the shell
  introPlayed: false,
  profileScroll: 0,
  blogState: { query: "", tag: "", page: 1 },
  blogScroll: 0,
  resumeOverlay: null,
};

let lastRoutedHref = null;

/** Visitors' AI chat: its code is only loaded when AI is on (config.js). */
const setChatSource = AI_ENABLED ? (source) => import("./ai/chat.js").then((m) => m.setChatSource(source)) : () => {};

// Inside the editor's live-preview frame: no intro animations, no preview bar.
const EMBEDDED = typeof window !== "undefined" && window.self !== window.top;

// The editor pushes every change here; the portfolio re-renders in place
// (no page reload, scroll kept). Only the same-origin parent may talk to us.
let liveJson = null;
let liveGithub; // { login, avatar_url } of the resume's GitHub account, for its photo
const previewGithub = () => {
  if (liveGithub !== undefined) return liveGithub;
  try {
    return JSON.parse(sessionStorage.getItem("mz-preview-github") || "null");
  } catch {
    return null;
  }
};
if (EMBEDDED) {
  addEventListener("message", async (e) => {
    if (e.origin !== location.origin || e.source !== window.parent || e.data?.type !== "mz-preview") return;
    const json = JSON.stringify(e.data.resume ?? {});
    const github = e.data.github?.login ? { login: String(e.data.github.login), avatar_url: String(e.data.github.avatar_url || "") } : null;
    if (json === liveJson && JSON.stringify(github) === JSON.stringify(liveGithub)) return;
    liveJson = json;
    liveGithub = github;
    if (!parsePath().preview) return;
    const y = scrollY;
    state.key = null;
    await route();
    scrollTo(0, y);
  });
}

// ============================================================================
// ROUTING
// ============================================================================

async function route() {
  const path = parsePath();
  debug("route", path, location.hash);

  if (path.view !== "portfolio") {
    leaveEditing();
    closeResume();
    resetPortfolio();
    const { loadId } = state;
    if (path.view === "docs") {
      try {
        const { renderDocs } = await showWorking(import("./views/docs.js"));
        if (loadId !== state.loadId) return; // gone on to another page meanwhile
        renderDocs();
      } catch {
        return showError("This page couldn't be loaded. Check your connection and try again.");
      }
    } else if (path.view === "edit") return showWorking(routeEdit(navigate, path.target)).catch(() => showError("The editor couldn't be loaded. Check your connection and try again."));
    else if (path.view === "preview") renderPreviewEditor((_, { edit }) => navigate(`${BASE_PATH}preview/view${edit ? "/edit" : ""}`));
    else renderLanding();
    focusMain();
    return;
  }

  const key = path.preview ? "preview" : `${path.source}:${path.id.toLowerCase()}`;
  if (state.key === key && state.vm && !location.hash.startsWith("#see=")) {
    const swap = () => {
      renderSub(path.sub);
      afterRender();
    };
    // Moving to another page of the same portfolio cross-fades (View Transitions);
    // in-page jumps (#section) and reduced motion swap at once
    if (document.startViewTransition && !prefersReducedMotion() && state.page && pageKey(path.sub) !== state.page && !isEditing()) {
      document.documentElement.dataset.nav = /^post:|^project:/.test(pageKey(path.sub)) ? "forward" : /^post:|^project:/.test(state.page) ? "back" : "across";
      const t = document.startViewTransition(swap);
      t.ready.catch(() => {}); // a quicker next navigation skips this one: fine
      t.finished.finally(() => delete document.documentElement.dataset.nav);
    } else swap();
    return;
  }

  // A different portfolio: never carry edit mode into it (or its error page)
  leaveEditing();
  resetPortfolio();
  const loadId = state.loadId;
  let result;

  if (path.preview) {
    // ?demo: the placeholder template (used by the homepage's live mock)
    const demo = new URLSearchParams(location.search).has("demo");
    const json = liveJson ?? (demo ? JSON.stringify(templateResume()) : getPreviewJson());
    try {
      if (!json) throw new Error("no preview");
      const { resume } = analyzeResume(json);
      // On localhost, posts the dev server serves with --posts (never in production)
      const posts = await localDevPosts();
      if (loadId !== state.loadId) return;
      result = { status: "ok", data: { resume, github: previewGithub(), repos: [], posts, source: { type: "preview", id: "preview", hasResume: true } } };
    } catch {
      navigate(`${BASE_PATH}preview`, { replace: true });
      return;
    }
  } else {
    showLoading();
    result = await collectPortfolioData(path.source, path.id, { force: location.hash.startsWith("#see=") }); // a private link needs what's there now
    if (loadId !== state.loadId) return; // navigated elsewhere while loading
  }

  switch (result.status) {
    case "notfound":
      return showNotFound(path.id, result.reason);
    case "ratelimited":
      return showRateLimited(result.resetAt);
    case "invalid":
      return showInvalidResume(result.error, null);
    case "error":
      return showError(result.message, result);
  }

  const { data } = result;
  if (!data.resume && !data.repos.length) return showEmpty(path.id);
  state.data = data; // kept for in-place re-renders while editing
  if (!(await showPortfolio(data, key, path.base, loadId))) return;
  renderSub(path.sub);
  afterRender();
  if (result.offline) showOfflineBanner(result);
  // Shown from this browser's saved copy: check GitHub/Drive quietly, and redraw if the owner changed anything
  else if (result.savedAt && Date.now() - result.savedAt > 60 * 1000) refreshInBackground(path, key, loadId, data);
}

/** What visitors see, as a comparable string (resume, posts and their versions, repos). */
const fingerprint = (d) => JSON.stringify([d.resume, (d.posts || []).map((p) => [p.slug, p.updatedAt]), (d.repos || []).map((r) => [r.name, r.pushed_at || r.updated_at]), d.contact]);

async function refreshInBackground(path, key, loadId, shown) {
  const fresh = await collectPortfolioData(path.source, path.id, { force: true }).catch(() => null);
  if (fresh?.status !== "ok" || loadId !== state.loadId || state.key !== key) return;
  if (fresh.offline) return isEditing() ? undefined : showOfflineBanner(fresh);
  if (isEditing()) {
    // Never redrawn under someone's hands: the page they go back to has it. Unless they published meanwhile
    if (state.data === shown) state.data = fresh.data;
    return;
  }
  if (fingerprint(fresh.data) === fingerprint(shown)) return;
  const y = scrollY;
  const sub = parsePath().sub;
  teardownAnimations();
  resetStyleConfig();
  state.data = fresh.data;
  if (!(await showPortfolio(fresh.data, key, path.base, loadId))) return;
  state.introPlayed = true; // a redraw, not a first visit: no intro again
  renderSub(sub);
  scrollTo(0, y);
  afterRender();
}

/**
 * Re-renders the current portfolio from an edited resume, without refetching
 * and without intro animations (edit mode). Keeps the scroll position.
 */
async function rerenderPortfolio(resume) {
  if (!state.data || !state.vm) return;
  const y = scrollY;
  const sub = parsePath().sub;
  const focused = document.activeElement; // e.g. a field in an edit panel: keep typing
  teardownAnimations();
  resetStyleConfig();
  if (!(await showPortfolio({ ...state.data, resume }, state.key, state.base))) return;
  state.introPlayed = true;
  renderSub(sub);
  scrollTo(0, y);
  afterRender();
  if (focused?.isConnected && focused !== document.activeElement) focused.focus({ preventScroll: true });
}

// Clears everything one portfolio applied (its colors, fonts, radius, motion,
// theme default) so the next page never inherits another owner's look.
function resetPortfolio() {
  state.loadId++;
  setChatSource(null);
  closeResume(); // its overlay must not stay over the next page
  document.body.classList.remove("is-sparse");
  teardownAnimations();
  document.querySelector(".offline-banner")?.remove();
  resetStyleConfig();
  state.key = null;
  state.vm = null;
  state.shell = null;
  state.page = null;
  state.introPlayed = false;
  state.profileScroll = 0;
  state.blogState = { query: "", tag: "", page: 1 };
  state.blogScroll = 0;
  setOwnerDefault("auto");
}

// ============================================================================
// PORTFOLIO DATA → STATE
// ============================================================================

/** Keeps a contact request that came as a link, until it's answered. */
async function keepAsk(hash) {
  const [{ readAskHash }, { addAsk }] = await Promise.all([import("./passes.js"), import("./asks-store.js")]);
  await addAsk(readAskHash(hash)); // throws for a link that isn't whole
}

/** The resume without its private details, or with those this visitor was let see (ask.js). */
async function withPasses(data) {
  const { resume } = splitContact(data.resume);
  let kept = null;
  try {
    kept = localStorage.getItem("mz-passes");
  } catch {
    /* storage blocked */
  }
  if (!data.source?.id || data.source.type === "preview" || !(kept || location.hash.startsWith("#see="))) return resume;
  try {
    const { mayHavePass, passValues } = await import("./ask.js");
    if (!mayHavePass(data)) return resume;
    return joinContact(structuredClone(resume), await passValues(data));
  } catch {
    return resume; // the page itself must not wait for this to work
  }
}

/** Prepares a portfolio; returns false if the visitor navigated away meanwhile. */
async function showPortfolio(data, key, base, loadId = state.loadId) {
  // details "on request" show in the editor only: outside it, the owner sees what visitors see
  if (data.resume && !isEditing()) data = { ...data, resume: await withPasses(data) };
  const { config, warnings } = normalizeConfig(data.resume?.meta || {});
  if (warnings.length) debug("config warnings", warnings);

  const vm = buildViewModel(data, config);
  // README covers (raw host) and GitHub language colors, with a capped wait
  await Promise.race([
    Promise.all([enrichProjectCovers(vm.projects, 8, config.projects), config.tags.languageColors ? loadLanguageColors() : null]),
    new Promise((r) => setTimeout(r, 2500)),
  ]);
  if (loadId !== state.loadId) return false;

  // This owner's look applies only now, while their portfolio is shown
  applyStyleConfig(config);
  setOwnerDefault(config.theme.mode);
  if (EMBEDDED) config.animation.intro = "none";
  setTagOptions({ languageColors: config.tags.languageColors });

  // Uploaded images live in the gist as text files; resolve them to data: URLs
  // (into locals: a newer navigation may win while these are fetched)
  const [photo, banner] = await Promise.all([resolveImage(pickPhoto(vm, config)), resolveImage(config.banner.image)]);
  // Uploaded project covers are gist text files too
  await Promise.all(vm.projects.filter((p) => isGistImage(p.image)).map(async (p) => (p.image = await resolveImage(p.image))));
  if (loadId !== state.loadId) return false;

  state.key = key;
  state.base = base;
  state.vm = vm;
  state.config = config;
  state.photo = photo;
  state.banner = banner;
  state.shell = null;
  state.page = null;
  state.introPlayed = false;
  // Visitors' AI chat (runs on their device; nothing loads until they open it)
  setChatSource(AI_ENABLED && config.chat.enabled && data.resume && !EMBEDDED ? () => splitContact(state.data?.resume || data.resume).resume : null);
  return true;
}

function pickPhoto(vm, config) {
  const p = config.profile.photo;
  if (p === "none") return "";
  if (p === "gh" || p === "github") return vm.basics.githubAvatar || vm.basics.image;
  return p || vm.basics.image || vm.basics.githubAvatar || "";
}

function ctx() {
  const { config } = state;
  return {
    base: state.base,
    editing: isEditUrl(), // edit mode shows the tabs even when Home is the only one (to add more)
    locale: config.text.locale,
    present: config.text.present,
    photo: state.photo,
    bannerImage: state.banner,
    homeHref: BASE_PATH,
    // GitHub-backed portfolios have an RSS feed (private/services/post-meta.js)
    feedHref: /^(gh|auto):/.test(state.key || "") ? `${state.base}/feed.xml` : "",
    embedded: EMBEDDED,
    preloadResume: () => loadResumeViewer().catch(() => {}), // about to be opened: pointed at or focused
    // asking for a detail that's on request: straight to the owner's devices, or by email
    ask: !isEditing() && state.data?.source?.type !== "preview" && (state.data?.contact?.inbox?.length || state.vm?.basics.email)
      ? (key) => showWorking(import("./ask.js")).then((m) => m.openAsk(state.data, state.vm.basics, key)).catch(() => toast("The form couldn't be loaded. Check your connection and try again.", "error")) : null,
    openResume: () => navigate(`${state.base}/resume${isEditing() ? "/edit" : ""}`),
  };
}

// ============================================================================
// SHELLS — "profile": banner, identity, tabs · "page": slim bar (project pages)
// ============================================================================

function ensureShell(kind, active) {
  if (state.shell === kind) return;
  const { vm, config } = state;
  const c = ctx();
  const app = document.getElementById("app");
  app.setAttribute("aria-busy", "false");
  if (kind === "profile") traceIfDissolving();

  const top =
    kind === "profile"
      ? [buildHeader(vm, config, c), buildTabs(vm, config, c, active)]
      : kind === "post"
        ? [buildPageBar(vm, config, c, { backHref: `${state.base}/blog${listQuery("", state.blogState)}`, backLabel: config.text.tabs.blog || "Blog" })]
        : [buildPageBar(vm, config, c, { backHref: `${state.base}#projects`, backLabel: "Projects" })];

  app.replaceChildren(
    ...[
      h("a.skip-link", { href: "#main" }, "Skip to content"),
      vm.source.type === "preview" && !EMBEDDED ? buildPreviewBar() : null,
      ...top,
      h("main.portfolio", { id: "main", tabindex: "-1", dataset: { shell: kind } }, h("div.view", { id: "view" })),
      buildFooter(vm, config, c),
    ].filter(Boolean),
  );
  state.shell = kind;
  state.page = null;
}

function buildPreviewBar() {
  return h("div.preview-bar", { role: "status" },
    h("span", svgIcon(ICONS.eye), "Preview — only you can see this"),
    h("a.btn.btn-ghost", { href: `${BASE_PATH}preview` }, "Start over"),
  );
}

// ============================================================================
// SUB-PAGES: profile · resume · blog · post · project · tab
// ============================================================================

function renderSub(sub) {
  const { vm, config } = state;
  if (!vm) return;
  if (sub.name !== "resume") closeResume();
  if (state.page === "profile") state.profileScroll = scrollY;

  // Project pages get their own layout
  if (sub.name === "project") {
    const project = vm.projects.find((p) => p.slug === sub.param);
    ensureShell("page");
    teardownAnimations();
    showView(
      `project:${sub.param}`,
      project ? buildProjectPage(project, vm, config, ctx()) : notFoundInline("That project doesn't exist.", `${state.base}#projects`, "All projects"),
      project ? `${project.name} — ${vm.basics.name}` : `Not found — ${vm.basics.name}`,
    );
    return;
  }

  // Posts get the slim page bar too, so the article starts near the top
  if (sub.name === "post" && config.blog.enabled && vm.posts.length > 0) {
    const post = vm.posts.find((p) => p.slug === sub.param);
    // blog/<slug> naming a series, not a post: that series' page
    const series = !post && !sub.series ? vm.posts.find((p) => p.series && seriesSlug(p.series) === sub.param)?.series : "";
    if (series) {
      ensureShell("profile", "blog");
      setActiveTab("blog");
      teardownAnimations();
      const fresh = state.page !== `series:${sub.param}`;
      showView(`series:${sub.param}`, buildBlogList(vm, config, ctx(), { query: "", tag: "", page: 1, series }), `${series} — ${vm.basics.name}`);
      restoreBlogScroll(fresh);
      return;
    }
    // Every post answers at its own address: series parts live under their series
    const postHere = `${state.base}/blog/${postPath(post)}${isEditUrl() ? "/edit" : ""}`;
    if (post && postHere !== location.pathname) {
      history.replaceState(history.state, "", `${postHere}${location.search}${location.hash}`);
    }
    if (state.page === "blog" || state.page?.startsWith("series:")) state.blogScroll = scrollY; // back to the same spot in the list
    ensureShell("post");
    teardownAnimations();
    showView(
      `post:${sub.param}`,
      post ? buildBlogPost(post, vm, config, ctx()) : notFoundInline("That post doesn't exist.", `${state.base}/blog`, config.text.tabs.blog || "Blog"),
      post ? `${post.title} — ${vm.basics.name}` : `Not found — ${vm.basics.name}`,
    );
    return;
  }

  const tabKey = sub.name === "tab" ? sub.param : sub.name === "blog" ? "blog" : "profile";
  ensureShell("profile", tabKey);
  setActiveTab(tabKey);

  if (sub.name === "profile" || sub.name === "resume") {
    if (state.page !== "profile") {
      renderProfile(document.getElementById("view"));
      state.page = "profile";
      const target = location.hash.length > 1 && document.getElementById(decodeURIComponent(location.hash.slice(1)));
      if (target) target.scrollIntoView();
      else scrollTo({ top: state.profileScroll });
    } else if (location.hash.length > 1) {
      document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    if (sub.name === "resume") openResume();
    return;
  }

  teardownAnimations();
  const blogOn = config.blog.enabled && vm.posts.length > 0;
  const back = (msg) => notFoundInline(msg, state.base, config.text.tabs.profile || "Profile");

  if (sub.name === "blog" && blogOn) {
    const fresh = state.page !== "blog";
    const { tag, page } = state.blogState;
    const list = buildBlogList(vm, config, ctx(), state.blogState); // reads the tag and the page from the address
    if (state.blogState.tag !== tag) state.blogScroll = 0; // another list, from its top
    if (state.blogState.tag !== tag || state.blogState.page !== page) state.page = null; // a tag on a card: the same page, another list
    showView("blog", list, `${config.text.tabs.blog || "Blog"} — ${vm.basics.name}`);
    restoreBlogScroll(fresh);
  } else if (sub.name === "tab") {
    // Link tabs have no page, except while editing (where they're set up)
    const tab = config.tabs.find((t) => t.slug === sub.param && (t.type !== "link" || isEditing()));
    showView(`tab:${sub.param}`, tab ? buildTabPage(tab, vm, config, ctx()) : back("That page doesn't exist."), tab ? `${tab.label} — ${vm.basics.name}` : `Not found — ${vm.basics.name}`);
  } else {
    showView("missing", back("That page doesn't exist."), `Not found — ${vm.basics.name}`);
  }
}

/** Back from a post: the list scrolls to where the reader left it. */
function restoreBlogScroll(fresh) {
  if (!fresh || !state.blogScroll) return;
  const top = state.blogScroll;
  scrollTo({ top });
  requestAnimationFrame(() => scrollTo({ top })); // again once late layout settles
  state.blogScroll = 0;
}

/** The showView key a route will render (see renderSub). */
function pageKey(sub) {
  if (sub.name === "post" || sub.name === "project" || sub.name === "tab") return `${sub.name}:${sub.param}`;
  return sub.name === "blog" || sub.name === "missing" ? sub.name : "profile";
}

function showView(page, node, title) {
  if (state.page === page) return;
  document.getElementById("view").replaceChildren(node);
  state.page = page;
  if (title) document.title = title;
  scrollTo({ top: 0 });
  if (!document.querySelector(".sheet")) focusMain(); // never steal focus from an edit panel
}

function renderProfile(view) {
  const { vm, config } = state;
  updateHead(vm, config);
  const c = ctx();
  traceIfDissolving();
  const hidden = new Set(config.sections.hide);
  const sections = [];
  const builders = new Map();

  for (const key of config.sections.order) {
    if (hidden.has(key)) continue;
    const entry = SECTION_BUILDERS[key];
    const el = entry?.build(vm, config, c);
    if (!el) continue;
    builders.set(el, entry.build);
    sections.push({ key, label: config.text.sections[key] || entry.label, el });
  }

  // Short, related sections sit side by side on wide screens
  const SMALL = new Set(["languages", "interests", "awards", "certificates", "publications", "references", "volunteer"]);
  const isSmall = (s) => SMALL.has(s.key) && s.el.querySelectorAll(".card, .chip-card").length <= 3;
  const blocks = [];
  for (let i = 0; i < sections.length; i++) {
    if (isSmall(sections[i]) && sections[i + 1] && isSmall(sections[i + 1])) {
      blocks.push(h("div.section-pair", sections[i].el, sections[i + 1].el));
      i++;
    } else blocks.push(sections[i].el);
  }
  const content = h("div.sections", blocks);
  // Little content: the header becomes a centered hero instead of a sparse page
  document.body.classList.toggle("is-sparse", sections.length <= 1);
  const nav = config.navbar.enabled && sections.length >= 4 ? buildSectionNav(sections.map(({ key, label }) => ({ key, label }))) : null;
  view.replaceChildren(...[nav, content].filter(Boolean));

  if (!state.introPlayed) {
    state.introPlayed = true;
    const header = document.querySelector(".profile-header");
    const items = [header, ...sections.map((s) => s.el)].filter(Boolean);
    builders.set(header, buildHeader);
    setupAnimations(items, config.animation, (el) => builders.get(el) || null);
  }
  traceSources(false);
}

/** Before the first portfolio render with the dissolve intro, record where each element is built. */
function traceIfDissolving() {
  traceSources(!state.introPlayed && state.config?.animation?.intro === "dissolve");
}

function notFoundInline(message, href, label) {
  return h("div.status-card.inline", h("p", message), h("a.btn.btn-ghost", { href }, svgIcon(ICONS.arrowLeft), label));
}

function setActiveTab(name) {
  document.querySelectorAll(".tabs .tab").forEach((t) => {
    if (t.dataset.tab === name) t.setAttribute("aria-current", "page");
    else t.removeAttribute("aria-current");
  });
}

// ============================================================================
// RESUME OVERLAY (/<id>/resume)
// ============================================================================

async function openResume() {
  if (state.resumeOverlay || !state.vm?.hasResume) return;
  const { config, vm } = state;
  let closed = false; // before its code had loaded
  state.resumeOverlay = () => { closed = true; };
  const onClose = ({ quiet } = {}) => {
    state.resumeOverlay = null;
    if (quiet) return; // the editor took its place, or the route moved on
    if (parsePath().sub?.name === "resume") {
      history.replaceState(null, "", state.base + location.search);
      lastRoutedHref = location.href;
    }
  };
  let viewer;
  try {
    viewer = await showWorking(Promise.all([loadResumeViewer(), nextPaint()]).then(([m]) => m), 0);
  } catch {
    if (!closed) onClose();
    return toast("The resume couldn't be loaded. Check your connection and try again.", "error");
  }
  if (closed) return;
  if (viewer.resumeEditorOpen()) {
    state.resumeOverlay = null;
    return;
  }
  // The same window as the resume editor, without the editing; Edit on your own resume
  state.resumeOverlay = viewer.openResumeViewer({
    resume: vm.resume,
    theme: config.resume.theme,
    login: vm.source?.type === "gh" && (!vm.source.resumeFile || vm.source.resumeFile === "resume.json") ? vm.source.id : "",
    allowPrint: config.resume.print,
    canEdit: canEditResume(),
    onEdit: editResume,
    onThemeChange: setResumeTheme,
    onClose,
  });
}

function closeResume() {
  if (!state.resumeOverlay) return;
  const close = state.resumeOverlay;
  state.resumeOverlay = null;
  if (typeof close === "function") close();
  else close?.close?.();
}

// ============================================================================
// <head>: title, description, Open Graph, JSON-LD
// ============================================================================

function setMeta(attr, key, value) {
  let el = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (!value) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", value);
}

function updateHead(vm, config) {
  const b = vm.basics;
  const title = config.seo.title || (b.label ? `${b.name} — ${b.label}` : b.name);
  const description = (config.seo.description || b.summary || `${b.name}'s portfolio`).slice(0, 300);
  const image = safeUrl(config.seo.image || state.photo || "");
  document.title = title;
  setMeta("name", "description", description);
  setMeta("property", "og:title", title);
  setMeta("property", "og:description", description);
  setMeta("property", "og:type", "profile");
  setMeta("property", "og:url", location.href.split("#")[0]);
  setMeta("property", "og:image", image);
  setMeta("name", "twitter:card", image ? "summary" : "");
  let canonical = document.head.querySelector('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement("link");
    canonical.rel = "canonical";
    document.head.appendChild(canonical);
  }
  canonical.href = location.href.split("#")[0].split("?")[0];

  let ld = document.getElementById("mz-jsonld");
  if (!ld) {
    ld = document.createElement("script");
    ld.type = "application/ld+json";
    ld.id = "mz-jsonld";
    document.head.appendChild(ld);
  }
  ld.textContent = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Person",
    name: b.name,
    jobTitle: b.label || undefined,
    description: b.summary || undefined,
    email: b.email ? `mailto:${b.email}` : undefined,
    url: b.url || location.href.split("#")[0],
    image: image || undefined,
    sameAs: b.profiles.map((p) => p.url),
  }).replace(/</g, "\\u003c");
}

// ============================================================================
// INIT
// ============================================================================

function focusMain() {
  requestAnimationFrame(() => document.getElementById("main")?.focus({ preventScroll: true }));
}

export function init() {
  rescueRedirect();
  initTheme();
  // A stored GitHub token without its user: restore it, then redraw what shows the account
  repairSession().then((ok) => ok && dispatchEvent(new CustomEvent("mz-auth", { detail: {} })));
  interceptLinks();
  setupEditing({
    state,
    rerender: rerenderPortfolio,
    // Colors, fonts and theme only (while site settings are open over the page)
    restyle: (resume) => {
      const { config } = normalizeConfig(resume?.meta || {});
      resetStyleConfig();
      applyStyleConfig(config);
      setOwnerDefault(config.theme.mode);
    },
    setPublished: (resume) => {
      state.data = { ...state.data, resume };
    },
  });
  history.scrollRestoration = "manual";

  // Fragment navigation fires both popstate and hashchange in most browsers;
  // route once per URL.
  const onNavigate = () => {
    if (location.href === lastRoutedHref) return;
    lastRoutedHref = location.href;
    const path = parsePath();
    if (path.view === "docs" && document.querySelector(".docs-page") && location.hash) return; // in-page anchors
    route();
  };
  // from a contact request's notification, or the link in its email
  const fromRequest = new URLSearchParams(location.search).has("requests");
  if (fromRequest) {
    const { hash } = location; // from an email, the request itself
    history.replaceState(history.state, "", location.pathname);
    (hash ? keepAsk(hash) : Promise.resolve()).then(() => {
      if (session()) openAccountSettings("contact");
      else toast(hash ? "Sign in, then open Account settings → Contact details to answer this request." : "Sign in to answer your contact requests.");
    }).catch(() => toast("This request couldn't be opened. Open the link from the email again, or reply to the email.", "error"));
  }
  addEventListener("popstate", onNavigate);
  addEventListener("hashchange", onNavigate);
  // Signing in/out redraws pages that show the account (landing, editor)
  addEventListener("mz-auth", () => {
    const view = parsePath().view;
    if (view === "edit" || view === "landing") route();
    else if (view === "portfolio" && state.vm) {
      // The header shows the account (avatar or "Sign in"): rebuild the page around it
      state.shell = null;
      state.page = null;
      renderSub(parsePath().sub);
      afterRender();
    }
  });

  // Back from a sign-in: store the token before the first render. Google
  // always returns to the site root, so go on to where sign-in started.
  const signInReturn = isSignInReturn();
  if (signInReturn) {
    completeSignIn()
      .then((result) => {
        if (result?.returnPath && result.returnPath !== location.pathname + location.search) history.replaceState(null, "", result.returnPath);
      })
      .finally(onNavigate);
  } else onNavigate();

  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register(new URL("../sw.js", import.meta.url), { scope: BASE_PATH }).then(() => checkOnVisit()).catch(() => {});
    // Signed in, or installed: the editor and the rest work offline too. Asked again when an update takes over
    // Opened from the version before, and a new one is ready: show it, unless the page is already in use
    let inUse = !navigator.serviceWorker.controller || signInReturn || fromRequest;
    for (const type of ["pointerdown", "keydown", "wheel"]) addEventListener(type, () => (inUse = true), { once: true, passive: true });
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!inUse && !isEditing() && performance.now() < 20_000) location.reload();
      inUse = true;
    });
    const keepApp = () => {
      if (session() || matchMedia("(display-mode: standalone)").matches || navigator.standalone) {
        navigator.serviceWorker.ready.then((reg) => reg.active?.postMessage({ type: "mz-keep-app" })).catch(() => {});
      }
    };
    keepApp();
    try {
      if (localStorage.getItem("mz-push-device")) import("./contact-access.js").then((m) => m.keepReachable()).catch(() => {});
    } catch { /* storage blocked */ }
    navigator.serviceWorker.addEventListener("controllerchange", keepApp);
    // Signed in with "Sync followed blogs" on: follow what this account follows (at most hourly)
    try {
      if (Date.now() - Number(localStorage.getItem("mz-follows-synced") || 0) > 60 * 60 * 1000) {
        localStorage.setItem("mz-follows-synced", String(Date.now()));
        syncFollows().catch(() => {});
      }
    } catch { /* storage blocked */ }
  }
}
