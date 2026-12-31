// ============================================================================
// EDIT CORE — the draft resume, undo/redo, forms, settings, JSON, blog posts
// and saving. The portfolio page itself is the preview: edit/mode.js shows
// these panels in the Customize drawer and re-renders the page through
// hooks.onChange(). Drafts are kept in this browser (localStorage) and can be
// saved to a secret gist to continue on another device.
// ============================================================================

import { h, svgIcon, toast, downloadFile, parseFrontmatter, choiceDialog, showWorking } from "../utils.js";
import { ICONS, logoImg } from "../icons.js";
import { BASE_PATH } from "../router.js";
import { CONFIG_SCHEMA, DEFAULT_CONFIG, COLOR_TOKENS, normalizeConfig, migrateLegacy, isValidColor, AI_ENABLED } from "../config.js";
import { parseResumeJson, getResumeFilename } from "../data.js";
import { unpack } from "../resume-file.js";
import { onRequestOf, contactChosen, contactValues, contactList, CONTACT_KEYS } from "../contact.js";
import { checkPalette, darkHex, fixPalette, CHECK_TOKEN } from "../palette.js";
import { CURATED_THEMES } from "../resume/index.js";
import { SECTIONS } from "../template.js";
import { getPath, setPath, setConfigValue, isEmpty, prune, History, diffSummary } from "../editor-core.js";
import { postFields } from "../posts.js";
import { TOKEN_HELP_URL, signIn } from "../github.js";
import { storage } from "../storage.js";
import { googleLoginUrl, renewGoogleToken } from "../google.js";
import { loginUrl } from "../account.js";
import { imageToDataUrl, IMAGE_FILES } from "../images.js";
import { selectMenu } from "../ui.js";
import { settingsLayout } from "./settings-ui.js";
import { postDrafts } from "./post-drafts.js";

/** "photoShape" / "two-column" → "Photo shape" / "Two column" */
const humanize = (v) => String(v).replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[-_]/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());

const DRAFT_KEY = "mz-editor-draft";
const LOCAL_DRAFT_KEY = "mz-editor-draft-local"; // not saved in any account yet (the preview): kept apart, so trying things there never replaces your own draft
const draftKey = (source) => (!source || source.type === "local" ? LOCAL_DRAFT_KEY : DRAFT_KEY);

/** Set by edit/mode.js: onChange re-renders the page, onSaved reloads it from GitHub. */
export const hooks = { onChange: () => {}, onSaved: () => {}, onStatus: () => {} };

// ============================================================================
// STATE
// ============================================================================

const ed = {
  user: null, // GitHub user when signed in
  resume: null,
  base: null, // last saved / loaded version (pruned), for "unsaved changes" + diff
  source: null, // { type: "gist" | "drive", id, filename, updatedAt, url, folderId? } | { type: "local" }
  savedAt: null,
  saving: false,
  dirty: false,
  history: null,
  posts: null, // [{ gistId, filename, title, … }] once loaded
  root: null, // the Site settings window, while open
  query: { settings: "", settingsGroup: "" },
  unknown: [], // contact details marked "on request" whose value wasn't found: never taken for deleted
  phoneSeen: false, // had a phone number, or its owner chose who sees it
};

const store = {
  get(key) {
    try {
      return JSON.parse(localStorage.getItem(key) || "null");
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  },
  remove(key) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  },
};

function ago(value) {
  if (!value) return "";
  // A linked account's stamp holds one time per store ("<github>|<google>"): the newest counts
  const times = String(value).split("|").map((t) => Date.parse(t)).filter(Number.isFinite);
  if (!times.length) return "";
  const ts = Math.max(...times);
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const hrs = Math.round(m / 60);
  if (hrs < 24) return `${hrs} h ago`;
  return new Date(ts).toLocaleDateString();
}

/** Starts editing a resume. base = the saved version (null when it isn't saved anywhere yet). */
function begin(resume, source, { base = null, savedAt = null, draft = true } = {}) {
  ed.resume = resume;
  ed.source = source;
  ed.base = base;
  ed.savedAt = savedAt;
  ed.history = new History(resume);
  ed.dirty = computeDirty();
  const known = contactValues(resume);
  ed.unknown = onRequestOf(resume).filter((k) => !known[k]);
  ed.phoneSeen = Boolean(known.phone);
  if (draft) saveDraft();
}

// ============================================================================
// CHANGE HANDLING
// ============================================================================

const snapshot = () => JSON.stringify(prune(ed.resume));

function computeDirty() {
  if (!ed.resume) return false;
  if (!ed.base) return !isEmpty(prune(ed.resume));
  return snapshot() !== JSON.stringify(ed.base);
}

/** Call after every edit. key = the field path, so typing merges into one undo step. */
function changed({ rerender = false, key = null } = {}) {
  // a phone number typed for the first time starts out of the public file
  if (!ed.phoneSeen && /(^|:)basics\.phone$/.test(key || "") && contactValues(ed.resume, ["phone"]).phone) {
    ed.phoneSeen = true;
    setOnRequest([...onRequestOf(ed.resume), "phone"]);
    toast("Visitors will see “Phone on request”, not the number. To change that, tap it on your portfolio.");
  }
  ed.history?.push(ed.resume, key);
  afterChange();
  if (rerender) renderPanel();
}

function afterChange() {
  ed.dirty = computeDirty();
  saveDraft();
  updateStatus();
  hooks.onChange();
}

function undo() {
  const prev = ed.history?.undo();
  if (!prev) return;
  ed.resume = prev;
  afterChange();
  renderPanel({ keepFocus: true });
}

function redo() {
  const next = ed.history?.redo();
  if (!next) return;
  ed.resume = next;
  afterChange();
  renderPanel({ keepFocus: true });
}

function saveDraft() {
  if (!ed.resume) return;
  ed.draftFailed = !store.set(draftKey(ed.source), { resume: ed.resume, source: ed.source, base: ed.base, savedAt: ed.savedAt, editedAt: new Date().toISOString(), dirty: ed.dirty });
  if (ed.draftFailed) updateStatus("Draft too large to keep in this browser");
}

/** The draft kept in this browser: of the published portfolio, or (local) of one not published yet. */
function readDraft({ local = false } = {}) {
  let d = store.get(local ? LOCAL_DRAFT_KEY : DRAFT_KEY);
  const old = local && !d ? store.get(DRAFT_KEY) : null; // an older version kept both in one place
  if (old?.source?.type === "local") d = old;
  return d && d.resume && typeof d.resume === "object" ? d : null;
}

// Drafts are kept in localStorage, so leaving only needs a warning when that failed.
function beforeUnload(e) {
  if (ed.dirty && ed.draftFailed) {
    e.preventDefault();
    e.returnValue = "";
  }
}

// ============================================================================
// INPUTS
// ============================================================================

let uid = 0;

function field(label, input, hint) {
  const id = `f${++uid}`;
  const control = input.control || input; // custom selects label their button
  control.id = id;
  const error = h("p.ed-field-error", { id: `${id}-err`, "aria-live": "polite" });
  control.setAttribute("aria-describedby", `${id}-err`);
  return h("div.ed-field", h("label", { for: id }, label), input, hint ? h("p.ed-hint", hint) : null, error);
}

function iconButton(icon, label, onclick, extra = "") {
  return h(`button.ed-icon-btn${extra}`, { type: "button", "aria-label": label, title: label, onclick }, svgIcon(ICONS[icon] || icon));
}

// ============================================================================
// PANEL TOOLS
// ============================================================================

function warningsBox(warnings, label) {
  return h("details.ed-warnings", h("summary", svgIcon(ICONS.alert), label),
    h("ul", warnings.map((w) => h("li", w))));
}

// ============================================================================
// SITE SETTINGS (generated from CONFIG_SCHEMA)
// ============================================================================

function cfgRoot(create = false) {
  ed.resume.meta ||= {};
  let c = ed.resume.meta["mz-portfolio-config"];
  if (Array.isArray(c)) {
    if (!c[0] && create) c[0] = {};
    return c[0] || {};
  }
  if (!c || typeof c !== "object") {
    if (!create) return {};
    c = ed.resume.meta["mz-portfolio-config"] = {};
  }
  return c;
}

function setCfg(path, value) {
  const def = getPath(DEFAULT_CONFIG, path);
  const root = cfgRoot(true);
  const same = JSON.stringify(value) === JSON.stringify(def);
  setConfigValue(root, path, same ? undefined : value);
  if (isEmpty(cfgRoot())) {
    if (Array.isArray(ed.resume.meta["mz-portfolio-config"])) ed.resume.meta["mz-portfolio-config"] = [{}];
    else delete ed.resume.meta["mz-portfolio-config"];
  }
  if (isEmpty(ed.resume.meta)) delete ed.resume.meta;
}

/** Who sees the contact details. Always written, even when empty: it says the owner has chosen (contact.js). */
function setOnRequest(keys) {
  ed.phoneSeen = true;
  setConfigValue(cfgRoot(true), ["contact", "onRequest"], CONTACT_KEYS.filter((k) => keys.includes(k)));
}

const isLeaf = (n) => n && typeof n === "object" && "type" in n && "desc" in n;
// ---------- how each setting reads and looks (the schema stays technical) ----------
// label, hint: plain words. options: names for enum values. control: "chips"
// (pick several), "tags" (type your own), "select" (forced dropdown).
// hidden: edited elsewhere. when(config): shown only when it matters.
// redraw: other settings depend on it.
const SETTING_UI = {
  "theme.mode": { label: "First visit", hint: "What new visitors see. They can switch, and their choice is kept.", options: { auto: "Their device", light: "Light", dark: "Dark" } },
  "typography.font": { label: "Typeface", options: { sans: "Sans", serif: "Serif", mono: "Mono" } },
  "typography.scale": { label: "Text size", format: (v) => `${Math.round(v * 100)}%` },
  "shape.radius": { label: "Corners", options: { none: "Square", small: "Slight", medium: "Rounded", large: "Round" } },
  "text.tagline": { label: "Line under your name", hint: "Empty: your job title from the resume." },
  "text.bio": { label: "About text", hint: "Empty: the summary from your resume." },
  "text.contact_message": { label: "Contact message", hint: "A line above your contact links at the bottom." },
  "text.locale": { label: "Date language", hint: "How dates are written, e.g. en-GB (7 March) or en-US (March 7).", placeholder: "en-US" },
  "text.present": { label: "Word for ongoing", hint: "Shown instead of an end date, e.g. \"Present\" or \"Now\"." },
  "text.sections": { label: "Section titles", hint: "Rename a section. Empty keeps the usual title." },
  "text.tabs": { label: "Tab names", hint: "Empty keeps \"Profile\" and \"Blog\"." },
  "profile.photo": { hidden: true },
  "profile.photoShape": { label: "Shape", options: { circle: "Circle", rounded: "Rounded", square: "Square" } },
  "banner.image": { hidden: true },
  "banner.aspect": { label: "Height", options: { short: "Short", medium: "Medium", tall: "Tall" } },
  "banner.overlay": { label: "Darken the image", hint: "Keeps your name readable on busy photos." },
  "header.resume": { label: "Show your resume", hint: "A Resume button under your name opens the printable version.", redraw: true },
  "header.links": { hidden: true }, "header.lines": { hidden: true }, "header.menu": { hidden: true },
  "contact.onRequest": { hidden: true }, // set on each detail (edit/mode.js)
  "navbar.enabled": { redraw: true, label: "Section menu", hint: "Dots at the side on computers, a bar at the bottom on phones." },
  "navbar.labels": { label: "Names beside the dots", options: { hover: "On hover", always: "Always" }, when: (c) => c.navbar.enabled },
  "projects.layout": { label: "Layout", options: { grid: "Grid", list: "List", horizontal: "Row" } },
  "projects.imagePosition": { label: "Cover image", options: { top: "Top", left: "Left", right: "Right", bottom: "Bottom", none: "None" } },
  "projects.sort": { label: "Order", options: { resume: "As in resume", stars: "Most stars", name: "A–Z", recent: "Recent" } },
  "projects.github": { redraw: true, label: "GitHub repositories", options: { all: "All", matched: "In resume", none: "None" }, hint: "\"In resume\": only repos that match a project in your resume." },
  "projects.exclude": { label: "Hide these projects", control: "tags", hint: "Type a name and press Enter." },
  "projects.hideFromRepos": { hidden: true },
  "projects.limit": { label: "Show at most", format: (v) => (v ? `${v}` : "All") },
  "projects.showStars": { label: "Star counts" },
  "projects.showForks": { label: "Forked repositories", when: (c) => c.projects.github !== "none" },
  "skills.display": { label: "Style", options: { list: "List", tags: "Tags", progress: "Bars" }, hint: "Bars use each group's level." },
  "skills.githubLanguages": { label: "Languages from GitHub", hint: "Adds a group with the languages in your repositories." },
  "tags.languageColors": { label: "Language colors", hint: "Tags like \"JavaScript\" get GitHub's color for them." },
  "blog.enabled": { redraw: true, label: "Blog tab", hint: "Shown once you have posts." },
  "blog.perPage": { label: "Posts per page", when: (c) => c.blog.enabled },
  "blog.showTags": { label: "Tags", when: (c) => c.blog.enabled },
  "blog.search": { label: "Search box", when: (c) => c.blog.enabled },
  "resume.theme": { hidden: true },
  "resume.download": { hidden: true }, // resume.json is offered only in the editor now
  "resume.print": { label: "Print button", hint: "Print or save as PDF.", when: (c) => c.header.resume },
  "chat.enabled": { hidden: !AI_ENABLED, label: "AI chat", hint: "Answers visitors' questions from your portfolio. Runs on their device: no account or key." },
  "animation.intro": { label: "Sections appear", control: "select", redraw: true, options: { none: "At once", fade: "Fade in", slide: "Slide up", stagger: "One by one", typewriter: "Typewriter", blueprint: "Blueprint", code: "Typed as code", dissolve: "Dissolve" } },
  "animation.duration": { label: "Length", format: (v) => `${v}s`, when: (c) => c.animation.intro !== "none" },
  "animation.speed": { label: "Speed", format: (v) => `${v}×`, when: (c) => ["code", "dissolve"].includes(c.animation.intro) },
  "animation.easing": { label: "Motion", options: { smooth: "Smooth", linear: "Even", spring: "Bouncy" }, when: (c) => c.animation.intro !== "none" },
  "animation.hover.lift": { label: "Lift" },
  "animation.hover.shadow": { label: "Shadow" },
  "animation.hover.glow": { label: "Glow" },
  "animation.code.source": { label: "Typed code", options: { js: "JavaScript", html: "HTML" }, when: (c) => c.animation.intro === "code" },
  "animation.code.speed": { label: "Typing speed", format: (v) => `${v}×`, when: (c) => c.animation.intro === "code" },
  "animation.code.maxPerSection": { label: "Longest per section", format: (v) => `${v}s`, when: (c) => c.animation.intro === "code" },
  "seo.title": { label: "Page title", hint: "In search results and browser tabs. Empty: your name and title." },
  "seo.description": { label: "Description", hint: "Under the title in search results. Empty: your summary." },
  "seo.image": { label: "Preview image", hint: "Shown when your link is shared. Empty: your photo.", placeholder: "https://…" },
  "footer.text": { label: "Footer text", hint: "Empty: © year and your name." },
  "footer.credit": { label: "\"Built with mz-portfolio\"" },
  "footer.lastUpdated": { label: "Last updated date" },
};
const SUB_TITLES = { "animation.hover": "Cards on hover", "animation.code": "Typed-as-code intro" };
const LONG_TEXT = new Set(["bio", "contact_message", "description"]);

/** Label and hint on the left, the control on the right (wide screens). */
const inline = (el) => (el.classList.add("ed-inline"), el);

function cfgInput(path, node, current, config = null) {
  const key = path[path.length - 1];
  const ui = SETTING_UI[path.join(".")] || {};
  if (ui.hidden) return null;
  if (ui.when && config && !ui.when(config)) return null;
  const label = ui.label || key.replace(/([A-Z])/g, " $1").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
  const hint = ui.hint ?? (node.type === "boolean" ? "" : node.desc);
  const fieldKey = `cfg.${path.join(".")}`;
  const set = (v) => {
    setCfg(path, v);
    changed({ key: fieldKey });
    if (ui.redraw) queueMicrotask(() => renderPanel({ keepFocus: true }));
  };
  const name = (v) => ui.options?.[v] || humanize(v);

  switch (node.type) {
    case "enum": {
      if (node.values.length <= 5 && ui.control !== "select") {
        const wrap = h("div.ed-seg.ed-seg-field", { role: "radiogroup", "aria-label": label });
        const paint = (v) => wrap.querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.v === v)));
        for (const v of node.values) wrap.appendChild(h("button.ed-seg-btn", { type: "button", role: "radio", dataset: { v }, onclick: () => { paint(v); set(v); } }, name(v)));
        paint(current);
        return h("div.ed-field.ed-stack", h("span.ed-label", label), hint ? h("p.ed-hint", hint) : null, wrap);
      }
      const sel = selectMenu({ options: node.values.map((v) => ({ value: v, label: name(v) })), value: current, onChange: set });
      return inline(field(label, sel, hint));
    }
    case "boolean": {
      // a switch on the right; the whole row toggles it
      const box = h("input.ed-switch", { type: "checkbox", role: "switch", checked: current ? true : null });
      box.addEventListener("change", () => set(box.checked));
      const id = `f${++uid}`;
      box.id = id;
      return h("div.ed-field.ed-switch-row", h("label.ed-switch-text", { for: id }, h("span.ed-switch-label", label), hint ? h("span.ed-hint", hint) : null), box);
    }
    case "number": {
      // a slider with its value beside it
      const step = node.max <= 10 ? (node.max <= 2 ? 0.05 : 0.25) : 1;
      const out = h("output.ed-range-value");
      const show = (v) => (out.textContent = ui.format ? ui.format(v) : String(v));
      const r = h("input.ed-range", { type: "range", min: node.min, max: node.max, step, value: current ?? node.default, "aria-label": label });
      r.addEventListener("input", () => show(Number(r.value)));
      r.addEventListener("change", () => set(Number(r.value)));
      show(Number(r.value));
      return h("div.ed-field.ed-stack", h("div.ed-range-head", h("span.ed-label", label), out), hint ? h("p.ed-hint", hint) : null, r);
    }
    case "array": {
      const list = [...(current || [])];
      if (node.values) {
        // pick several from a fixed list
        const wrap = h("div.ed-chip-picks", { role: "group", "aria-label": label });
        for (const v of node.values) {
          wrap.appendChild(h("button.ed-chip-pick", { type: "button", "aria-pressed": String(list.includes(v)), onclick: (e) => {
            const on = e.currentTarget.getAttribute("aria-pressed") !== "true";
            e.currentTarget.setAttribute("aria-pressed", String(on));
            const next = node.values.filter((x) => (x === v ? on : list.includes(x)));
            list.splice(0, list.length, ...next);
            set(next);
          } }, name(v)));
        }
        return h("div.ed-field.ed-stack", h("span.ed-label", label), hint ? h("p.ed-hint", hint) : null, wrap);
      }
      // your own words, as removable tags
      const tags = h("div.ed-tags-input");
      const input = h("input.ed-tags-new", { type: "text", placeholder: "Add…", "aria-label": `Add to ${label}` });
      const draw = () => tags.replaceChildren(...list.map((v, i) => h("span.ed-tag", v, h("button", { type: "button", "aria-label": `Remove ${v}`, onclick: () => { list.splice(i, 1); set([...list]); draw(); } }, svgIcon(ICONS.close)))), input);
      input.addEventListener("keydown", (e) => {
        if ((e.key === "Enter" || e.key === ",") && input.value.trim()) {
          e.preventDefault();
          list.push(input.value.trim());
          input.value = "";
          set([...list]);
          draw();
          input.focus();
        } else if (e.key === "Backspace" && !input.value && list.length) {
          list.pop();
          set([...list]);
          draw();
          input.focus();
        }
      });
      draw();
      return h("div.ed-field.ed-stack", h("span.ed-label", label), hint ? h("p.ed-hint", hint) : null, tags);
    }
    case "map": {
      // one row per key, its usual name as the placeholder
      const box = h("div.ed-map-rows");
      for (const k of node.keys) {
        const usual = path.join(".") === "text.sections" ? SECTIONS.find((s) => s.key === k)?.label || humanize(k) : humanize(k);
        const inp = h("input.input", { type: "text", placeholder: usual, value: current?.[k] || "", "aria-label": `${usual}: new name` });
        inp.addEventListener("input", () => {
          const next = { ...(getPath(cfgRoot(), path) || {}) };
          if (inp.value.trim()) next[k] = inp.value;
          else delete next[k];
          setCfg(path, next);
          changed({ key: fieldKey });
        });
        box.appendChild(h("label.ed-map-row", h("span", usual), inp));
      }
      return h("div.ed-field.ed-stack", h("span.ed-label", label), hint ? h("p.ed-hint", hint) : null, box);
    }
    default: {
      const long = LONG_TEXT.has(key);
      const placeholder = ui.placeholder || (node.default ? String(node.default) : "");
      const t = long ? h("textarea.input", { rows: "3", placeholder }) : h("input.input", { type: "text", placeholder });
      t.value = current && current !== node.default ? current : "";
      t.addEventListener("input", () => {
        setCfg(path, t.value);
        changed({ key: fieldKey });
      });
      return field(label, t, hint);
    }
  }
}

// ---------- photo & banner pickers ----------
// The choice lives only in the portfolio settings (profile.photo /
// banner.image): basics.image and your GitHub avatar are never changed.

/** The GitHub account behind this resume: its GitHub profile, else the signed-in user. */
function githubForPreview() {
  const p = (ed.resume?.basics?.profiles || []).find((x) => /github/i.test(String(x?.network || "")));
  const ghUser = ed.user?.provider === "google" ? null : ed.user;
  const login = String(p?.username || String(p?.url || "").match(/github\.com\/([^/?#]+)/i)?.[1] || ghUser?.login || "");
  if (!login) return null;
  const own = ghUser && ghUser.login.toLowerCase() === login.toLowerCase();
  return { login, avatar_url: own ? ghUser.avatar_url : `https://github.com/${encodeURIComponent(login)}.png` };
}

/**
 * Uploads a picked image into the resume gist as a .txt file (gists only hold
 * text) and returns its raw link. The link includes the commit, so a new
 * upload never shows a cached old image.
 */
/**
 * The signed-in owner's storage, for saving. A Google sign-in lasts an hour:
 * when it ran out while editing, it's renewed first (call this from a click,
 * so the small renewal window isn't blocked), or the error says what to do.
 */
async function liveStorage() {
  if (!storage()) await renewGoogleToken();
  const backend = storage();
  if (!backend) throw new Error("Your Google sign-in has run out. Sign in again to save; your changes are kept in this browser.");
  return backend;
}

/** True once the resume exists in the signed-in account (gist or Drive). */
const published = () => !!ed.source && ed.source.type !== "local";

async function uploadImage(kind, file) {
  if (!ed.user) {
    openSignIn();
    return "";
  }
  const backend = await liveStorage();
  if (!published()) {
    toast(`Saving your portfolio to ${backend.label} first…`);
    await save();
    if (!published()) return "";
  }
  const dataUrl = await imageToDataUrl(file, kind === "photo"
    ? { maxWidth: 480, maxHeight: 480, square: true }
    : String(kind).startsWith("project") ? { maxWidth: 1600, maxHeight: 1000 }
    : { maxWidth: 1800, maxHeight: 900 });
  const name = (IMAGE_FILES[kind] || `portfolio-${String(kind).replace(/[^\w-]/g, "-")}.txt`).replace(/\.txt$/, "");
  return backend.uploadImage(ed.source, name, dataUrl);
}

function defaultTokens() {
  const cs = getComputedStyle(document.documentElement);
  return Object.fromEntries(COLOR_TOKENS.map((t) => [t, cs.getPropertyValue(`--${t}`).trim()]));
}

function colorsGroup(config) {
  const defaults = defaultTokens();
  const report = h("div.ed-contrast", { "aria-live": "polite" });
  const grid = h("div.ed-colors");

  const tokens = () => Object.fromEntries(COLOR_TOKENS.map((t) => [t, config.colors[t] || defaults[t]]));
  const updateReport = () => {
    const results = checkPalette(tokens());
    const bad = results.filter((r) => !r.ok);
    report.dataset.tone = bad.length ? "warn" : "ok";
    const fixes = bad.length ? fixPalette(tokens()) : {};
    report.replaceChildren(
      h("p", svgIcon(bad.length ? ICONS.alert : ICONS.check),
        bad.length ? `${bad.length} of ${results.length} readability checks fail` : `All ${results.length} readability checks pass in light and dark mode`),
      bad.length ? h("p.ed-hint", "Some colors are too close in brightness to the background behind them, so they are hard to read, especially on phones in sunlight and for people with low vision. Contrast is the brightness difference: text needs 4.5:1, borders and icons 3:1.") : null,
      bad.length ? h("ul", bad.map((r) => h("li", `${r.label} in ${r.scheme} mode: ${r.ratio}:1 (needs ${r.min}:1)${CHECK_TOKEN[r.label] ? ` · change “${CHECK_TOKEN[r.label]}”` : ""}`))) : null,
      Object.keys(fixes).length ? h("div.ed-contrast-fix",
        h("span", "Suggested: ", Object.entries(fixes).map(([t, hex]) => h("span.ed-fix-chip", h("span.ed-fix-dot", { style: `background:${hex}` }), `${t} ${hex}`))),
        h("button.btn.btn-ghost", { type: "button", onclick: () => { for (const [t, hex] of Object.entries(fixes)) setters[t]?.(hex); } }, "Fix automatically")) : null,
    );
  };
  const setters = {};

  for (const t of COLOR_TOKENS) {
    const value = config.colors[t] || "";
    const shown = isValidColor(value) && /^#/.test(value) ? value : defaults[t];
    const picker = h("input.ed-swatch", { type: "color", value: /^#[0-9a-f]{6}$/i.test(shown) ? shown : "#000000", "aria-label": `${t} color` });
    const text = h("input.input", { type: "text", placeholder: defaults[t], value, spellcheck: "false", "aria-label": `${t} hex value` });
    const dark = h("span.ed-dark", { title: "Generated dark-mode color" });
    const paintDark = () => {
      const hex = darkHex(t, config.colors[t] || defaults[t]);
      dark.style.background = hex;
      dark.title = `Dark mode: ${hex}`;
    };
    const apply = (v) => {
      config.colors[t] = v;
      setCfg(["colors", t], v);
      paintDark();
      updateReport();
      changed({ key: `cfg.colors.${t}` });
    };
    picker.addEventListener("input", () => {
      text.value = picker.value;
      text.removeAttribute("aria-invalid");
      apply(picker.value);
    });
    text.addEventListener("input", () => {
      const v = text.value.trim();
      const ok = v === "" || isValidColor(v);
      if (ok) text.removeAttribute("aria-invalid");
      else text.setAttribute("aria-invalid", "true");
      if (ok) {
        if (/^#[0-9a-f]{6}$/i.test(v)) picker.value = v;
        apply(v);
      }
    });
    const reset = iconButton("close", `Reset ${t} to the default`, () => {
      text.value = "";
      picker.value = /^#[0-9a-f]{6}$/i.test(defaults[t]) ? defaults[t] : "#000000";
      apply("");
    });
    setters[t] = (v) => {
      text.value = v;
      picker.value = v;
      text.removeAttribute("aria-invalid");
      apply(v);
    };
    paintDark();
    grid.appendChild(h("div.ed-color", h("span.ed-color-name", t), picker, dark, text, reset));
  }
  updateReport();
  return h("div", h("p.ed-hint", "The small square beside each picker shows the generated dark-mode color. Leave a field empty to use the default."), grid, report);
}

function sectionsGroup(config) {
  const list = h("ol.ed-order");
  const order = [...config.sections.order];
  const hidden = new Set(config.sections.hide);
  let from = null;
  const save = () => {
    setCfg(["sections", "order"], order);
    setCfg(["sections", "hide"], order.filter((k) => hidden.has(k)));
    changed();
  };
  const moveTo = (i, j) => {
    if (j < 0 || j >= order.length || i === j) return;
    const [k] = order.splice(i, 1);
    order.splice(j, 0, k);
    render();
    save();
  };
  const render = () => {
    list.replaceChildren(
      ...order.map((key, i) => {
        const box = h("input", { type: "checkbox", checked: hidden.has(key) ? null : true, "aria-label": `Show ${key}` });
        box.addEventListener("change", () => {
          box.checked ? hidden.delete(key) : hidden.add(key);
          li.dataset.hidden = String(hidden.has(key));
          save();
        });
        const li = h("li.ed-order-item", { draggable: "true", dataset: { hidden: String(hidden.has(key)) } },
          h("span.ed-grip", { "aria-hidden": "true" }, svgIcon(ICONS.grip)),
          box,
          h("span", key),
          iconButton("chevronUp", `Move ${key} up`, () => moveTo(i, i - 1)),
          iconButton("chevronDown", `Move ${key} down`, () => moveTo(i, i + 1)),
        );
        li.addEventListener("dragstart", (e) => {
          from = i;
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", key);
          li.classList.add("is-dragging");
        });
        li.addEventListener("dragend", () => li.classList.remove("is-dragging"));
        li.addEventListener("dragover", (e) => {
          if (from === null) return;
          e.preventDefault();
          li.classList.add("is-drop");
        });
        li.addEventListener("dragleave", () => li.classList.remove("is-drop"));
        li.addEventListener("drop", (e) => {
          e.preventDefault();
          if (from !== null) moveTo(from, i);
          from = null;
        });
        return li;
      }),
    );
  };
  render();
  return h("div", h("p.ed-hint", "Drag or use the arrows to reorder. Untick a section to hide it. Sections with no content are hidden automatically."), list);
}

// Site settings, grouped by what they change. Each group is a card with a
// plain title and a line about it; a side list (a chip row on phones) jumps
// between categories, and the search narrows everything down.
const SETTING_CARDS = {
  resumeTheme: ["Resume theme", "How the printable resume looks."],
  colors: ["Colors", "Your palette. Dark mode is generated from it."],
  theme: ["Light and dark", "Which mode visitors see first, and the switch."],
  typography: ["Fonts", "Typefaces and text size."],
  shape: ["Corners and depth", "Roundness and shadows."],
  header: ["Header", "The Resume button and what the ⋯ menu offers. Contact details are arranged on the page: drag them, or click one."],
  profile: ["Profile photo", "Its shape and size. Change the photo itself in Design → Photo."],
  banner: ["Banner", "Behind your name. Change the image in Design → Banner."],
  sections: ["Sections", "Their order, and which are shown."],
  navbar: ["Section menu", "The quick menu to jump between sections."],
  footer: ["Footer", "The line at the bottom of every page."],
  text: ["Wording", "Labels, date format and language."],
  projects: ["Projects", "Which GitHub repos show, and how."],
  skills: ["Skills", "How skill groups are shown."],
  tags: ["Tags", "The small labels on projects and skills."],
  blog: ["Blog", "Whether and how posts are listed."],
  resume: ["Your resume", "Whether visitors can open it, and what they can do with it."],
  chat: ["AI chat", "A chat that answers visitors' questions from your portfolio, on their own device."],
  animation: ["Animations", "The intro and scroll effects."],
  seo: ["Search and sharing", "How your portfolio appears in search results and link previews."],
  json: ["resume.json", "Everything, as raw JSON. For bulk edits."],
};
const SETTING_GROUPS = [
  ["style", "Style", ["colors", "theme", "typography", "shape", "animation"]],
  ["layout", "Layout", ["header", "profile", "banner", "sections", "navbar", "footer"]],
  ["content", "Content", ["text", "projects", "skills", "tags", "blog", "chat"]],
  ["resume", "Resume", ["resume", "resumeTheme"]],
  ["sharing", "Sharing", ["seo"]],
  ["advanced", "Advanced", ["json"]],
];

/** Opens the settings panel at one card (null: its first page). */
function focusSetting(card) {
  ed.query.settings = "";
  ed.query.settingsGroup = SETTING_GROUPS.find(([, , names]) => names.includes(card))?.[0] || "";
}

function settingsPanel() {
  // Migrate legacy config shapes once, so edits land where the app reads them
  const raw = cfgRoot();
  if (raw && Object.keys(raw).length) {
    const migrated = migrateLegacy(raw);
    if (JSON.stringify(migrated) !== JSON.stringify(raw)) {
      for (const k of Object.keys(raw)) delete raw[k];
      Object.assign(raw, migrated);
    }
  }
  const { config, warnings } = normalizeConfig(ed.resume.meta || {});

  const bodyFor = (name) => {
    const body = h("div.ed-set-body");
    if (name === "json") body.appendChild(jsonPanel());
    else if (name === "resumeTheme") {
      body.appendChild(field("Theme", selectMenu({
        options: [
          ...CURATED_THEMES.map((t) => ({ value: t.name, label: t.label })),
          ...(CURATED_THEMES.some((t) => t.name === config.resume.theme) ? [] : [{ value: config.resume.theme, label: config.resume.theme, hint: "From the JSON Resume registry" }]),
        ],
        value: config.resume.theme,
        onChange: (v) => {
          setPath(ed.resume, ["meta", "theme"], v);
          changed();
        },
      })));
    } else if (name === "colors") body.appendChild(colorsGroup(config));
    else if (name === "sections") body.appendChild(sectionsGroup(config));
    else {
      const node = CONFIG_SCHEMA[name];
      if (!node) return null;
      if (isLeaf(node)) { const el = cfgInput([name], node, getPath(config, [name]), config); if (el) body.appendChild(el); }
      else {
        const walk = (n, path) => {
          for (const [k, child] of Object.entries(n)) {
            if (k.startsWith("_") || (name === "resume" && k === "theme")) continue;
            if ((name === "profile" && k === "photo") || (name === "banner" && k === "image")) continue; // edited on the page
            if (name === "header" && ["links", "lines", "menu", "resume"].includes(k)) continue; // on the page, or under Resume
            if (isLeaf(child)) {
              const el = cfgInput([...path, k], child, getPath(config, [...path, k]), config);
              if (el) body.appendChild(el);
            } else {
              const sub = h("h4.ed-sub", SUB_TITLES[[...path, k].join(".")] || humanize(k));
              const before = body.children.length;
              body.appendChild(sub);
              walk(child, [...path, k]);
              if (body.children.length === before + 1) sub.remove();
            }
          }
        };
        walk(node, [name]);
      }
    }
    if (name === "resume") {
      // whether visitors see the resume at all comes first
      const el = cfgInput(["header", "resume"], CONFIG_SCHEMA.header.resume, config.header.resume, config);
      if (el) body.prepend(el);
    }
    return body.children.length ? body : null;
  };

  const groups = SETTING_GROUPS.map(([id, title, names]) => ({
    id, title,
    cards: names.map((name) => ({ name, title: SETTING_CARDS[name][0], desc: SETTING_CARDS[name][1], body: bodyFor(name) })),
  }));
  return settingsLayout({
    groups,
    query: ed.query.settings || "",
    onQuery: (q) => (ed.query.settings = q),
    group: ed.query.settingsGroup || "",
    onGroup: (id) => (ed.query.settingsGroup = id),
    notice: warnings.length ? warningsBox(warnings, `${warnings.length} setting(s) need attention`) : null,
  });
}

// ============================================================================
// SITE SETTINGS → JSON
// ============================================================================

/** JSON as colored spans: keys, strings, numbers, true/false/null, punctuation. */
function highlightJson(src) {
  const out = [];
  const re = /("(?:\\.|[^"\\\n])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b|([{}[\],:])/g;
  let last = 0;
  let m;
  while ((m = re.exec(src))) {
    if (m.index > last) out.push(document.createTextNode(src.slice(last, m.index)));
    if (m[1]) {
      out.push(h(m[2] ? "span.js-key" : "span.js-str", m[1]));
      if (m[2]) out.push(h("span.js-punct", m[2]));
    } else if (m[3]) out.push(h("span.js-num", m[3]));
    else if (m[4]) out.push(h("span.js-lit", m[4]));
    else out.push(h("span.js-punct", m[5]));
    last = re.lastIndex;
  }
  out.push(document.createTextNode(src.slice(last) + "\n"));
  return out;
}

function jsonPanel() {
  // a text area over a highlighted copy of the same text: you type in one, see the other
  const area = h("textarea.ed-code-input", { spellcheck: "false", autocapitalize: "off", autocomplete: "off", wrap: "off", "aria-label": "resume.json" });
  const hl = h("pre.ed-code-hl", { "aria-hidden": "true" });
  const gutter = h("div.ed-code-gutter", { "aria-hidden": "true" });
  area.value = JSON.stringify(ed.resume, null, 2);
  const paint = () => {
    hl.replaceChildren(...highlightJson(area.value));
    const lines = area.value.split("\n").length;
    if (gutter.childElementCount !== lines) gutter.replaceChildren(...Array.from({ length: lines }, (_, i) => h("span", String(i + 1))));
  };
  const sync = () => {
    hl.scrollTop = gutter.scrollTop = area.scrollTop;
    hl.scrollLeft = area.scrollLeft;
  };
  area.addEventListener("scroll", sync, { passive: true });
  area.addEventListener("keydown", (e) => {
    if (e.key !== "Tab" || e.shiftKey) return;
    e.preventDefault();
    area.setRangeText("  ", area.selectionStart, area.selectionEnd, "end");
    area.dispatchEvent(new Event("input"));
  });
  const status = h("p.ed-code-status", { "aria-live": "polite" }, "Edit, then apply. Changes made elsewhere show up here.");
  let parsed = null;
  const apply = h("button.btn.btn-primary", { type: "button", disabled: true, onclick: () => {
    if (!parsed) return;
    ed.resume = parsed;
    changed();
    apply.disabled = true;
    status.textContent = "Applied.";
    status.dataset.tone = "ok";
  } }, "Apply");
  const check = () => {
    try {
      parsed = unpack(parseResumeJson(area.value));
      const unchanged = JSON.stringify(parsed) === JSON.stringify(ed.resume);
      apply.disabled = unchanged;
      status.textContent = unchanged ? "Valid. No changes yet." : "Valid. Apply to use it.";
      status.dataset.tone = "ok";
      area.removeAttribute("aria-invalid");
    } catch (e) {
      parsed = null;
      apply.disabled = true;
      // point at the line, when the browser says where
      const pos = Number(String(e.message).match(/position (\d+)/)?.[1]);
      const line = Number.isFinite(pos) ? area.value.slice(0, pos).split("\n").length : null;
      status.textContent = line && !/line \d/i.test(e.message) ? `Line ${line}: ${e.message.replace(/ in JSON at position \d+.*/, "")}` : e.message.replace(/ in JSON at position \d+.*/, "");
      status.dataset.tone = "error";
      area.setAttribute("aria-invalid", "true");
    }
  };
  let t = null;
  area.addEventListener("input", () => {
    paint();
    sync();
    clearTimeout(t);
    t = setTimeout(check, 200);
  });
  const format = h("button.btn.btn-ghost", { type: "button", onclick: () => {
    try {
      area.value = JSON.stringify(JSON.parse(area.value), null, 2);
    } catch { /* the status says why */ }
    paint();
    check();
  } }, "Format");
  const download = h("button.btn.btn-ghost", { type: "button", onclick: () => downloadFile("resume.json", area.value, "application/json") }, "Download");
  paint();
  return h("div.ed-code-panel",
    h("div.ed-code", gutter, h("div.ed-code-main", hl, area)),
    h("div.ed-code-bar", status, h("div.ed-code-actions", download, format, apply)));
}

// ============================================================================
// BLOG POSTS (the editor is edit/post-page.js)
// ============================================================================

// post.gistId is the post's id in either store (a gist or a Drive file)
async function loadPosts() {
  ed.posts = await storage().listPosts(ed.source?.filename || getResumeFilename());
}

const POST_FIELDS = ["title", "date", "tags", "description", "image", "canonical", "draft", "body", "slug", "isPublic"];

const drafts = postDrafts(store);
const dropPostDraft = (id) => drafts.remove(id);

/** False when this browser couldn't keep it. */
function savePostDraft(p) {
  return drafts.set(p.gistId, { gistId: p.gistId, ...Object.fromEntries(POST_FIELDS.map((k) => [k, p[k]])), editedAt: new Date().toISOString() });
}

async function takePostDraft(p) {
  const d = drafts.get(p.gistId);
  if (!d) return;
  if (!POST_FIELDS.some((k) => JSON.stringify(d[k]) !== JSON.stringify(p[k]))) return;
  const choice = await choiceDialog("Restore your unsaved changes?",
    h("p", `You have unsaved changes to ${p.gistId ? `"${p.title}"` : "a new post"} from ${ago(d.editedAt)}.`),
    [["discard", "Discard them"], ["restore", "Restore", "primary"]]);
  if (choice === "restore") {
    for (const k of POST_FIELDS) if (k in d) p[k] = d[k];
    p.dirty = true;
  } else if (choice === "discard") dropPostDraft(p.gistId);
}

/** Reads a post's file (once) and fills in its fields; a new, empty post without one. */
async function loadPost(post) {
  if (post && !post.loaded) {
    const { text, createdAt, updatedAt } = await storage().readPost(post);
    const { metadata, body } = parseFrontmatter(text);
    const fields = postFields(metadata, { body, filename: post.filename, fallbackTitle: post.title, created: createdAt });
    // The slug is written back on save, so a later title change keeps the post's URL
    Object.assign(post, { loaded: true, ...fields, date: fields.date.slice(0, 10), body, updatedAt });
  }
  const p = post || {
    gistId: null, filename: "", slug: "", title: "", date: new Date().toISOString().slice(0, 10), tags: [], description: "", image: "", canonical: "", draft: false, body: "", isPublic: true, loaded: true,
  };
  await takePostDraft(p);
  return p;
}

const MD_ACTIONS = [
  ["bold", "Bold (Ctrl+B)", "bold"], ["italic", "Italic (Ctrl+I)", "italic"], ["heading", "Heading", "heading"],
  ["link", "Link (Ctrl+K)", "link"], ["code", "Code", "code"], ["list", "Bullet list", "list"],
  ["ordered", "Numbered list", "list"], ["quote", "Quote", "quote"], ["image", "Image", "image"],
];

// ============================================================================
// DIALOGS
// ============================================================================

function showChanges() {
  const changes = diffSummary(ed.base || {}, prune(ed.resume));
  choiceDialog("Unsaved changes",
    changes.length ? h("ul.ed-changes", changes.map((c) => h("li", c))) : h("p", "No changes."),
    [[null, "Close"], ...(changes.length ? [["save", ed.user ? "Save now" : "Sign in to save", "primary"]] : [])],
  ).then((v) => v === "save" && save());
}

// ============================================================================
// ACCOUNT
// ============================================================================

// Sign-in leaves the page (GitHub via /api/auth, Google directly) and comes
// back to /edit; app.js stores the token. The draft is in localStorage, so
// leaving the page loses nothing.
const LOGIN_URL = loginUrl(`${BASE_PATH}edit`);

function githubButton(label = "Sign in with GitHub", cls = "") {
  return h(`a.btn.btn-primary${cls}`, { href: LOGIN_URL, dataset: { external: "" } }, svgIcon(ICONS.github), label);
}

/** Null when this site has no Google client ID configured. */
function googleButton(label = "Continue with Google", cls = "") {
  const href = googleLoginUrl(`${BASE_PATH}edit`);
  return href ? h(`a.btn.btn-ghost${cls}`, { href, dataset: { external: "" } }, svgIcon(ICONS.google), label) : null;
}

function openSignIn() {
  const tokenForm = tokenSignInForm(() => dialog.close());
  const dialog = h("dialog.ed-dialog",
    h("div.ed-signin",
      h("div.ed-signin-mark", logoImg(40)),
      h("h2", "Sign in to save"),
      h("p.muted", "Your portfolio and blog posts are saved to your own account: as gists on GitHub, or in a folder in your Google Drive. Your draft stays here while you sign in."),
      githubButton("Continue with GitHub", ".ed-signin-github"),
      googleButton("Continue with Google", ".ed-signin-github"),
      h("details.ed-signin-token", h("summary", "Use a personal access token instead"), tokenForm),
      h("button.link-btn.ed-signin-cancel", { type: "button", onclick: () => dialog.close() }, "Not now"),
    ),
  );
  dialog.addEventListener("close", () => dialog.remove());
  document.body.appendChild(dialog);
  dialog.showModal();
}

function tokenSignInForm(done) {
  const input = h("input.input", { type: "password", autocomplete: "off", spellcheck: "false", placeholder: "ghp_… or github_pat_…", id: "gh-token" });
  const error = h("p.ed-error", { "aria-live": "polite" });
  const submit = h("button.btn.btn-primary", { type: "submit" }, "Sign in");
  return h("form", { onsubmit: async (e) => {
    e.preventDefault();
    error.textContent = "";
    submit.disabled = true;
    submit.textContent = "Checking…";
    try {
      ed.user = await signIn(input.value);
      done();
      toast(`Signed in as ${ed.user.login}`);
      await afterSignIn();
    } catch (err) {
      error.textContent = err.message;
      submit.disabled = false;
      submit.textContent = "Sign in";
    }
  } },
    h("ol.ed-steps",
      h("li", h("a", { href: TOKEN_HELP_URL, target: "_blank", rel: "noopener" }, "Create a token on GitHub"), " (opens with only the ", h("strong", "gist"), " permission ticked)."),
      h("li", "Copy the token and paste it below."),
    ),
    field("Token", input),
    h("p.ed-hint", "Saved in this browser until you sign out, and sent only to api.github.com."),
    error,
    h("div.ed-row", submit),
  );
}

/** A token sign-in changes who owns what's on screen: start fresh. */
async function afterSignIn() {
  location.reload();
}

async function fetchOwnResume() {
  return (await storage()?.findResume(getResumeFilename())) ?? null;
}

// ============================================================================
// SAVE / STATUS
// ============================================================================

let saveBtn = null;
let statusEl = null;
let undoBtn = null;
let redoBtn = null;

function updateStatus(note) {
  hooks.onStatus();
  if (undoBtn) undoBtn.disabled = !ed.history?.canUndo;
  if (redoBtn) redoBtn.disabled = !ed.history?.canRedo;
  if (saveBtn) {
    saveBtn.textContent = ed.saving ? "Publishing…" : !ed.user ? "Sign in to publish" : published() ? "Publish" : "Publish portfolio";
    saveBtn.disabled = ed.saving || (ed.user && published() && !ed.dirty);
  }
  if (!statusEl) return;
  let text;
  let tone;
  if (note) [text, tone] = [note, "warn"];
  // the same words as the resume, post and tab windows
  else if (ed.saving) [text, tone] = ["Publishing…", "busy"];
  else if (ed.dirty) [text, tone] = [published() ? "Draft saved · not published" : "Draft saved · never published", "warn"];
  else if (!published()) [text, tone] = ["Not published yet", "idle"];
  else [text, tone] = ["Published", "ok"];
  statusEl.textContent = text;
  statusEl.dataset.tone = tone;
  statusEl.title = ed.dirty ? "See what changed" : ed.savedAt ? `Published ${ago(ed.savedAt)}` : "";
  statusEl.disabled = !ed.dirty;
}

setInterval(() => statusEl?.isConnected && !ed.dirty && updateStatus(), 30_000);

/**
 * Asked once, before a phone number or street address goes (or stays) in a
 * file anyone can download. False: closed without an answer, so don't publish.
 */
async function askWhoSees() {
  if (contactChosen(ed.resume)) return true;
  const keys = Object.keys(contactValues(ed.resume, ["phone", "address"]));
  if (!keys.length) return true;
  const what = contactList(keys);
  const choice = await choiceDialog(`Who can see your ${what}?`, [
    h("p", `Your portfolio is saved in resume.json, a file anyone can download: not only recruiters, also programs that collect contact details.`),
    h("p", h("strong", "On request"), ` keeps your ${what} out of it, in your own private file. Visitors see that it's available and can ask you for it. Your own prints and PDFs still have it.`),
  ], [["public", "Everyone"], ["request", "On request", "primary"]]);
  if (!choice) return false;
  setOnRequest(choice === "request" ? keys : []);
  changed();
  return true;
}

/** Just taken out of the public file, but still in the older versions GitHub keeps. */
async function offerCleanHistory(backend, keys) {
  if (!keys.length || !backend.replaceGist || !(ed.source.type === "gist" || ed.source.parts?.github)) return;
  const what = contactList(keys);
  const choice = await choiceDialog("Take it out of the older versions too?", [
    h("p", `Your ${what} ${keys.length > 1 ? "are" : "is"} no longer in your resume.json. GitHub keeps every earlier version of a gist, though, and those still have ${keys.length > 1 ? "them" : "it"}, for anyone who looks.`),
    h("p", "Replacing the gist moves your portfolio, as it is now, to a new one and deletes the old one with its history. Your portfolio's address stays the same. Links to the gist itself, its stars and its comments are lost, and copies other people already made can't be taken back."),
  ], [["later", "Not now"], ["replace", "Replace the gist", "primary"]]);
  if (choice !== "replace") return choice === "later" && toast("You can still do it in Account settings → Data.");
  try {
    const made = await showWorking(backend.replaceGist(ed.source, `${JSON.stringify(ed.base, null, 2)}\n`));
    const moved = (r) => JSON.parse(made.relink(JSON.stringify(r)));
    begin(moved(ed.resume), made.source, { base: moved(ed.base), savedAt: ed.savedAt }); // with what was edited meanwhile
    updateStatus();
    backend.forgetCache();
    if (!ed.dirty) hooks.onSaved();
    hooks.onChange();
    toast("Replaced. The older versions are gone from GitHub.");
  } catch (e) {
    toast(e.message, "error");
  }
}

async function save() {
  if (!ed.resume || ed.saving) return;
  if (!ed.user) return openSignIn();
  ed.saving = true; // also while asking: a second press doesn't ask twice
  const go = await askWhoSees().finally(() => (ed.saving = false));
  if (!go) return;
  // a detail the owner cleared isn't "available on request" any more
  const has = contactValues(ed.resume);
  const marked = onRequestOf(ed.resume);
  const still = marked.filter((k) => has[k] || ed.unknown.includes(k));
  if (still.length !== marked.length) setOnRequest(still);
  const clean = prune(ed.resume);
  const content = `${JSON.stringify(clean, null, 2)}\n`;
  let leaving = [];
  let offer = null;
  ed.saving = true;
  updateStatus();
  try {
    const backend = await liveStorage();
    if (published()) {
      const remote = await backend.readResume(ed.source);
      if (remote.updatedAt !== ed.source.updatedAt) {
        const choice = await choiceDialog(`This portfolio changed on ${backend.label}`,
          h("p", `Someone (maybe you, elsewhere) saved it ${ago(remote.updatedAt)}, after you opened it here.`),
          [["cancel", "Cancel"], ["theirs", `Load the ${backend.label} version`], ["mine", "Overwrite with mine", "primary"]]);
        if (choice === "theirs") {
          const resume = parseResumeJson(await remote.read());
          begin(resume, { ...ed.source, updatedAt: remote.updatedAt }, { base: prune(resume), savedAt: remote.updatedAt });
          ed.saving = false;
          updateStatus();
          renderPanel(); // open forms show the loaded version
          hooks.onChange();
          toast(`Loaded the version from ${backend.label}.`);
          return;
        }
        if (choice !== "mine") {
          ed.saving = false;
          updateStatus();
          return;
        }
      }
      ed.source = await backend.writeResume(ed.source, content, ed.source.filename);
    } else {
      ed.source = await backend.writeResume(null, content, getResumeFilename());
      store.remove(LOCAL_DRAFT_KEY); // it's published: from now on its draft is the portfolio's
    }
    const changes = diffSummary(ed.base || {}, clean);
    const before = ed.base;
    const wasPublic = contactValues(ed.base, onRequestOf(clean).filter((k) => !onRequestOf(ed.base).includes(k)));
    leaving = Object.keys(wasPublic);
    ed.base = clean;
    ed.savedAt = new Date().toISOString();
    backend.forgetCache();
    ed.ownResume = null;
    const others = backend.copiesWith?.(ed.source, onRequestOf(clean)) || [];
    if (others.length) toast(`Published. Your ${others.join(" and ")} copy may still show your ${contactList(onRequestOf(clean))}: publish to it too (Account settings).`, "error");
    else toast(changes.length ? `Published: ${changes.slice(0, 3).join(" · ")}${changes.length > 3 ? " …" : ""}` : "Published.");
    offer = () => offerCleanHistory(backend, leaving);
    // people who may see a detail (private links, approved requests) see its new value
    if (JSON.stringify(contactValues(before)) !== JSON.stringify(contactValues(clean))) {
      import("../contact-access.js").then((m) => m.refreshPasses(clean)).catch(() => toast("Published, but people with a private link still see your earlier contact details. End those links and make new ones.", "error"));
    }
  } catch (e) {
    toast(e.message, "error");
  }
  ed.saving = false;
  ed.dirty = computeDirty();
  saveDraft();
  updateStatus();
  if (ed.dirty) return;
  hooks.onSaved();
  await offer?.();
}

// ============================================================================
// LAYOUT
// ============================================================================

function renderPanel({ keepFocus = false } = {}) {
  const slot = ed.root?.querySelector("#ed-panel");
  if (!slot) return;
  const focusedPath = keepFocus ? document.activeElement?.dataset?.path : null;
  const y = slot.scrollTop;
  const winY = scrollY;
  const panel = settingsPanel();
  slot.replaceChildren(panel);
  slot.scrollTop = y;
  if (scrollY !== winY) scrollTo(0, winY);
  if (focusedPath) slot.querySelector(`[data-path="${CSS.escape(focusedPath)}"]`)?.focus({ preventScroll: true });
}

// ============================================================================
// STATUS CONTROLS — edit/mode.js builds the bar and hands its buttons here
// ============================================================================

export function bindControls(controls) {
  ({ saveBtn = null, statusEl = null, undoBtn = null, redoBtn = null } = controls);
  updateStatus();
}

export {
  ed, store, ago, begin, changed, undo, redo, save, saveDraft, readDraft, computeDirty, updateStatus,
  renderPanel, focusSetting, loadPost, loadPosts, savePostDraft, dropPostDraft,
  githubForPreview, openSignIn, showChanges, choiceDialog,
  fetchOwnResume, liveStorage, beforeUnload, iconButton, field, setCfg, setOnRequest, DRAFT_KEY, LOGIN_URL, MD_ACTIONS,
};

export { cfgRoot, humanize, uploadImage };
