// ============================================================================
// THE SAVED FORM OF A PORTFOLIO — the only place that turns resume.json into
// what the app works with, and back. See AGENTS.md, Data rules.
//
// resume.json is NOT our format. It is the open JSON Resume standard
// (https://jsonresume.org/schema), many people had theirs before this app, and
// registry.jsonresume.org and other tools read the same file. So:
//   1. Everything of ours goes in meta["mz-portfolio-config"], nowhere else.
//   2. Standard fields keep their standard meaning and type.
//   3. Publishing changes only what was edited: unknown fields, empty fields
//      and the order of the file stay as they were.
//   4. Large text of ours (custom tabs) goes in files beside it.
// private/tests/resume-file.test.mjs checks this against the official schema.
//
// Saved form (pack)                          In the app (unpack)
//   config.projects.images[<name>] = [url]     project.image, project.images
//   tab.file = "portfolio-tab-x.txt"           tab.content (or tab.url)
//   config.version, meta.lastModified          not there / as is
// ============================================================================

import { slugify } from "./utils.js";
import { TAB_FILE, tabFileName } from "./files.js";

export const CONFIG_KEY = "mz-portfolio-config";
/** The version of OUR block's shape (never meta.version: that one is the standard's). Raise it, and
 *  read the old shape in unpack(), whenever an older app would misread or lose what's saved. */
export const CONFIG_VERSION = 2;
const SCHEMA_URL = "https://raw.githubusercontent.com/jsonresume/resume-schema/v1.0.0/schema.json";

const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const isBlank = (v) => v === undefined || v === null || (typeof v === "string" && !v.trim()) ||
  (typeof v === "object" && Object.values(v).every(isBlank));

/** Our block (older files may wrap it in a one-item list). */
export function configOf(resume) {
  const c = resume?.meta?.[CONFIG_KEY];
  const one = Array.isArray(c) ? c[0] : c;
  return isObject(one) ? one : null;
}

/** Puts our block back in the shape it had, or takes it out when nothing is left in it. */
function setConfig(resume, config) {
  const wrapped = Array.isArray(resume.meta?.[CONFIG_KEY]);
  if (config && Object.keys(config).length) {
    if (!isObject(resume.meta)) resume.meta = {};
    resume.meta[CONFIG_KEY] = wrapped ? [config] : config;
  } else if (resume.meta) {
    delete resume.meta[CONFIG_KEY];
    if (!Object.keys(resume.meta).length) delete resume.meta;
  }
}

const projectsOf = (resume) => (Array.isArray(resume?.projects) ? resume.projects.filter(isObject) : []);
const imagesOf = (p) => [...new Set([p.image, ...(Array.isArray(p.images) ? p.images : [])].filter((v) => typeof v === "string" && v.trim()))];

/** Each named project with its key in config.projects.images: its name, "#2" added for a second one of that name. */
function keyed(resume) {
  const seen = new Map();
  return projectsOf(resume).filter((p) => typeof p.name === "string" && p.name.trim()).map((project) => {
    const name = project.name.trim();
    const n = (seen.get(name) || 0) + 1;
    seen.set(name, n);
    return { project, key: n > 1 ? `${name}#${n}` : name };
  });
}

/** The names of the tab files a saved resume.json refers to. */
export function tabFilesOf(resume) {
  const tabs = configOf(resume)?.tabs;
  return Array.isArray(tabs) ? tabs.map((t) => t?.file).filter((f) => typeof f === "string" && TAB_FILE.test(f)) : [];
}

/**
 * Saved resume.json → what the app works with. Safe on a file from anywhere,
 * and on one that's already unpacked.
 * @param {object} saved
 * @param {{ file?: (name: string) => ({content?: string, url?: string}|null), strict?: boolean }} [o]
 *   file: finds a tab's file. strict (the editor): refuses a file a newer
 *   version of the app wrote, which saving from here could damage.
 */
export function unpack(saved, { file = () => null, strict = false } = {}) {
  const resume = structuredClone(saved);
  const config = configOf(resume);
  if (!config) return resume;
  if (strict && Number(config.version) > CONFIG_VERSION) {
    throw new Error("This portfolio was saved by a newer version of this site. Reload the page, then try again.");
  }
  delete config.version;
  const images = config.projects?.images;
  if (isObject(images)) {
    for (const { project, key } of keyed(resume)) {
      const list = Object.hasOwn(images, key) && Array.isArray(images[key]) ? images[key].filter((v) => typeof v === "string") : [];
      if (!list.length || imagesOf(project).length) continue;
      project.image = list[0];
      if (list.length > 1) project.images = list.slice(1);
    }
    delete config.projects.images;
    if (!Object.keys(config.projects).length) delete config.projects;
  }
  if (Array.isArray(config.tabs)) {
    for (const tab of config.tabs) {
      if (!isObject(tab) || typeof tab.file !== "string") continue;
      const found = TAB_FILE.test(tab.file) ? file(tab.file) : null;
      if (found?.url) tab.url = found.url;
      else tab.content = found?.content ?? "";
      delete tab.file;
    }
  }
  setConfig(resume, config);
  return resume;
}

/**
 * What the app works with → { resume, files } to save. files: { name: text }.
 * @param {object} resume
 * @param {{ before?: object|null, now?: string, inlineTabs?: boolean }} [o]
 *   before: the resume.json being replaced, as saved; null for a new file.
 *   inlineTabs: keep tab text inside (a single file to download).
 */
export function pack(resume, { before = null, now = "", inlineTabs = false } = {}) {
  let out = structuredClone(resume);
  const config = configOf(out) || {};
  const files = {};

  // Project images: the standard has no field for them. Ones that were already
  // on the project in the person's own file, and weren't changed, stay there.
  const had = new Map(keyed(before).map(({ project, key }) => [key, imagesOf(project).join("\n")]));
  const images = [];
  for (const { project, key } of keyed(out)) {
    const list = imagesOf(project);
    if (!list.length || had.get(key) === list.join("\n")) continue;
    images.push([key, list]);
    delete project.image;
    delete project.images;
  }
  if (images.length) config.projects = { ...(isObject(config.projects) ? config.projects : {}), images: Object.fromEntries(images) };

  if (Array.isArray(config.tabs) && !inlineTabs) {
    config.tabs = config.tabs.map((tab) => {
      if (!isObject(tab) || typeof tab.content !== "string" || !tab.content.trim() || tab.type === "link" || tab.type === "embed") return tab;
      const slug = slugify(tab.label || "").replace(/[^a-z0-9-]/g, "").slice(0, 40) || "page";
      let name = tabFileName(slug);
      for (let n = 2; name in files; n++) name = tabFileName(`${slug}-${n}`);
      files[name] = tab.content;
      const { content, ...rest } = tab;
      return { ...rest, file: name };
    });
  }

  delete config.version;
  setConfig(out, Object.keys(config).length ? { version: CONFIG_VERSION, ...config } : null);
  if (now) out.meta = { ...(isObject(out.meta) ? out.meta : {}), lastModified: `${new Date(now).toISOString().slice(0, 19)}Z` };
  if (before) out = keepFile(out, before);
  else if (now && !out.$schema) out = { $schema: SCHEMA_URL, ...out };
  return { resume: out, files };
}

/** One self-contained resume.json, to download or copy. */
export const exportFile = (resume) => pack(resume, { inlineTabs: true }).resume;

/** The same thing in two versions of a list: its name, title, school… */
const identity = (v) => (isObject(v) ? ["name", "title", "institution", "organization", "network", "language", "position", "startDate"].map((k) => v[k] || "").join("|") : "");

/** next, in before's order and with the empty fields before had (the editor drops those). */
function keepFile(next, before) {
  if (Array.isArray(next) && Array.isArray(before)) {
    return next.map((item, i) => {
      const id = identity(item);
      const same = (id.replace(/\|/g, "") && before.find((b) => identity(b) === id)) || (next.length === before.length ? before[i] : undefined);
      return same === undefined ? item : keepFile(item, same);
    });
  }
  if (!isObject(next) || !isObject(before)) return next;
  const out = {};
  for (const [k, v] of Object.entries(before)) {
    if (k === CONFIG_KEY) {
      if (k in next) out[k] = next[k]; // ours: written as we like
    } else if (k in next) out[k] = keepFile(next[k], v);
    else if (isBlank(v)) out[k] = v;
  }
  for (const [k, v] of Object.entries(next)) if (!(k in out)) out[k] = v;
  return out;
}
