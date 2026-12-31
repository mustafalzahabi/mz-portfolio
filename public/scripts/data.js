// ============================================================================
// DATA COLLECTION
// Loads the raw inputs for a portfolio — resume.json, GitHub profile + repos,
// blog posts — from GitHub gists or a Google Drive file/folder, with a
// per-portfolio localStorage snapshot for offline / rate-limited visits.
// Shaping the data for display happens in merge.js.
// ============================================================================

import {
  fetchGithubUser,
  fetchGistList,
  fetchRepos,
  fetchText,
  mapLimit,
  isRateLimited,
  getRateLimitResetAt,
  fetchDriveMeta,
  listDriveFolder,
  downloadDriveFile,
} from "./api.js";
import { parseFrontmatter } from "./utils.js";
import { postFields, sortPosts } from "./posts.js";
export { sortPosts };
import { unpack, tabFilesOf, configOf } from "./resume-file.js";
import { TAB_FILE, INBOX_FILE, passIdOf } from "./files.js";
import { debug } from "./log.js";
import { combineResumes, combinePosts, publicSources } from "./combine.js";

const SNAPSHOT_PREFIX = "mz-portfolio-data-";
const SNAPSHOT_TTL = 7 * 24 * 60 * 60 * 1000; // shown at once for a week; app.js refreshes it behind the page
const RECENT_KEY = "mz-recent";
const DRIVE_FOLDER_MIME = "application/vnd.google-apps.folder";

// ============================================================================
// RESUME FILE NAME (?gistname=my-cv → my-cv.json)
// ============================================================================

export function getResumeFilename() {
  const name = new URLSearchParams(location.search).get("gistname");
  if (name) {
    const clean = name.replace(/\.json$/i, "");
    if (/^[\w.-]+$/.test(clean)) return `${clean}.json`;
  }
  return "resume.json";
}

// ============================================================================
// JSON PARSING WITH FRIENDLY ERRORS
// ============================================================================

export class ResumeParseError extends Error {
  constructor(message, line, column) {
    super(message);
    this.name = "ResumeParseError";
    this.line = line;
    this.column = column;
  }
}

export function parseResumeJson(text) {
  try {
    const data = JSON.parse(String(text).replace(/^﻿/, ""));
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new ResumeParseError("The file must contain a JSON object ({ … }).");
    }
    return data;
  } catch (e) {
    if (e instanceof ResumeParseError) throw e;
    const pos = Number((e.message.match(/position (\d+)/) || [])[1]);
    let line, column;
    if (Number.isFinite(pos)) {
      const before = String(text).slice(0, pos);
      line = before.split("\n").length;
      column = pos - before.lastIndexOf("\n");
    } else {
      const lc = e.message.match(/line (\d+) column (\d+)/);
      if (lc) [line, column] = [+lc[1], +lc[2]];
    }
    const where = line ? ` (line ${line}, column ${column})` : "";
    throw new ResumeParseError(`resume.json isn't valid JSON${where}: ${e.message.replace(/^JSON\.parse: /, "")}`, line, column);
  }
}

// ============================================================================
// BLOG POSTS
// ============================================================================

function buildPost({ content, filename, fallbackTitle, created, updated, url, id }) {
  const { metadata, body } = parseFrontmatter(content);
  const fields = postFields(metadata, { body, filename, fallbackTitle, created });
  if (fields.draft) return null;
  return { ...fields, createdAt: created || "", updatedAt: updated, body, url, id };
}

/**
 * Unpublished posts from the dev server (`node private/tools/dev-server.mjs --posts
 * <folder>`), for the preview page on localhost only. Relative image paths
 * are pointed at the dev server's copy of the folder. [] anywhere else.
 */
export async function localDevPosts() {
  if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return [];
  try {
    const res = await fetch("/__dev/posts", { cache: "no-store" });
    if (!res.ok) return [];
    const files = await res.json();
    const posts = files.map(({ path, content, modified }) => {
      const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/") + 1) : "";
      const base = `/__dev/posts/${dir.split("/").map(encodeURIComponent).join("/")}`;
      const resolved = content.replace(/(!\[[^\]]*\]\()(?![a-z]+:|\/|#)([^)\s]+)/gi, (_, open, src) => open + base + src);
      return buildPost({ content: resolved, filename: path.split("/").pop(), created: modified, updated: modified, url: "", id: `local:${path}` });
    });
    return dedupeSlugs(posts.filter(Boolean));
  } catch {
    return [];
  }
}

function dedupeSlugs(posts) {
  const seen = new Map();
  for (const post of posts) {
    const n = seen.get(post.slug) || 0;
    seen.set(post.slug, n + 1);
    if (n) post.slug = `${post.slug}-${n + 1}`;
  }
  sortPosts(posts);
  return posts;
}

async function blogFromGists(gists, resumeFile) {
  const candidates = gists.filter((g) => {
    const names = Object.keys(g.files || {});
    return names.some((n) => /\.md$/i.test(n)) && !names.includes(resumeFile);
  });
  const posts = await mapLimit(candidates, 6, async (gist) => {
    const file = Object.values(gist.files).find((f) => /\.md$/i.test(f.filename));
    const content = await fetchText(file.raw_url);
    if (!content) return null;
    return buildPost({
      content,
      filename: file.filename,
      fallbackTitle: gist.description,
      created: gist.created_at,
      updated: gist.updated_at,
      url: gist.html_url,
      id: gist.id,
    });
  });
  return dedupeSlugs(posts.filter(Boolean));
}

// ============================================================================
// CONTACT REQUESTS AND PASSES (passes.js): only where each file is. They're read
// when someone asks, or opens a private link (ask.js).
// ============================================================================

/** @param {[string, object][]} files name and how readPublicFile finds it */
function contactFiles(files) {
  const out = { inbox: [], passes: {} };
  for (const [name, ref] of files) {
    if (name === INBOX_FILE) out.inbox.push(ref);
    else if (passIdOf(name)) out.passes[passIdOf(name)] = ref;
  }
  return out;
}

/** The text of a file contactFiles() found, never a saved copy; null when it's gone or can't be read. */
export const readPublicFile = (ref) => (ref.drive ? downloadDriveFile(ref.drive) : fetchText(ref.url, { cache: "no-store" }));

// the newest version, not the one that was listed: an ended pass must stop working
const newestRaw = (url) => String(url).replace(/\/raw\/[0-9a-f]{40}\//, "/raw/");

// ============================================================================
// SOURCES
// ============================================================================

const DRIVE_ID = /^[A-Za-z0-9_-]{20,}$/;

async function loadFromGithub(username) {
  // Together, not in a row. Unless this may be a Drive folder's id: then only the first is spent on finding out
  const rest = () => Promise.all([fetchGistList(username), fetchRepos(username)]);
  const ahead = DRIVE_ID.test(username) ? null : rest();
  const userResult = await fetchGithubUser(username);
  if (userResult.status === "notfound") return { status: "notfound", reason: "github-user" };
  if (userResult.status === "ratelimited") return { status: "ratelimited", resetAt: getRateLimitResetAt() };
  if (userResult.status === "error") return { status: "error", message: "Couldn't reach GitHub. Check your connection and try again." };

  const resumeFile = getResumeFilename();
  const [{ gists, rateLimited, failed }, repos] = await (ahead || rest());
  if (rateLimited && !gists.length) return { status: "ratelimited", resetAt: getRateLimitResetAt() };
  if (failed) return { status: "error", message: "Couldn't reach GitHub. Check your connection and try again." };

  // More than one: the one changed last, which is also the one the editor opens (storage.js)
  const gist = gists.filter((g) => g.files?.[resumeFile]).sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))[0];
  let resume = null;
  const tabUrls = {}; // the portfolio's own tab files: name → where to load it
  if (gist) {
    for (const [name, f] of Object.entries(gist.files)) if (TAB_FILE.test(name)) tabUrls[name] = f.raw_url;
    const text = await fetchText(gist.files[resumeFile].raw_url);
    if (text === null) return { status: "error", message: `Found ${resumeFile} but couldn't download it. Try again in a moment.` };
    // throws ResumeParseError. A tab's text is loaded when it's opened
    resume = unpack(parseResumeJson(text), { file: (name) => (tabUrls[name] ? { url: tabUrls[name] } : null) });
  }

  const posts = await blogFromGists(gists, resumeFile);

  return {
    status: "ok",
    data: {
      resume,
      github: userResult.user,
      repos,
      posts,
      tabUrls,
      contact: contactFiles(gists.flatMap((g) => Object.values(g.files || {}).map((f) => [f.filename, { url: newestRaw(f.raw_url) }]))),
      source: {
        type: "gh",
        id: username,
        resumeFile,
        resumeUrl: gist?.html_url || "",
        updatedAt: gist?.updated_at || "",
        hasResume: !!resume,
      },
    },
  };
}

async function loadFromDrive(id) {
  const metaResult = await fetchDriveMeta(id);
  if (metaResult.status === "nokey") {
    return { status: "error", reason: "drive-key", message: "Google Drive portfolios aren't enabled on this site (no Google API key is configured)." };
  }
  if (metaResult.status === "notfound") return { status: "notfound", reason: "drive" };
  if (metaResult.status === "error") return { status: "error", message: "Couldn't reach Google Drive. Check your connection and try again." };

  const meta = metaResult.meta;
  const resumeFile = getResumeFilename();
  let resumeText = null;
  let resumeMeta = meta;
  let posts = [];
  let files = [];

  if (meta.mimeType === DRIVE_FOLDER_MIME) {
    files = await listDriveFolder(id);
    resumeMeta = files.find((f) => f.name === resumeFile) || files.find((f) => /\.json$/i.test(f.name));
    if (!resumeMeta) return { status: "notfound", reason: "drive-resume" };
    resumeText = await downloadDriveFile(resumeMeta.id);
    const mdFiles = files.filter((f) => /\.md$/i.test(f.name));
    posts = (
      await mapLimit(mdFiles, 6, async (f) => {
        const content = await downloadDriveFile(f.id);
        return content
          ? buildPost({ content, filename: f.name, created: f.createdTime, updated: f.modifiedTime, url: f.webViewLink, id: f.id })
          : null;
      })
    ).filter(Boolean);
    posts = dedupeSlugs(posts);
  } else {
    resumeText = await downloadDriveFile(id);
  }

  if (resumeText === null) return { status: "error", message: "The Drive file exists but couldn't be downloaded. Make sure it's shared as \"Anyone with the link\"." };
  const saved = parseResumeJson(resumeText);
  // Drive has no public link to a file's text, so tabs are loaded with the rest
  const tabs = new Map(await Promise.all(tabFilesOf(saved).map(async (name) => {
    const f = files.find((x) => x.name === name);
    return [name, f ? await downloadDriveFile(f.id) : null];
  })));
  const resume = unpack(saved, { file: (name) => (tabs.get(name) ? { content: tabs.get(name) } : null) });

  return {
    status: "ok",
    data: {
      resume,
      github: null,
      repos: [],
      posts,
      contact: contactFiles(files.map((f) => [f.name, { drive: f.id }])),
      source: {
        type: "gd",
        id,
        resumeFile: resumeMeta?.name || resumeFile,
        resumeUrl: resumeMeta?.webViewLink || "",
        updatedAt: resumeMeta?.modifiedTime || "",
        hasResume: true,
      },
    },
  };
}

/** GitHub repos for a Drive resume that lists a GitHub profile. */
async function attachGithubToDrive(data) {
  const gh = (data.resume?.basics?.profiles || []).find((p) => /github/i.test(p.network || "") || /github\.com\//i.test(p.url || ""));
  const username = gh?.username || gh?.url?.match(/github\.com\/([A-Za-z0-9-]+)/)?.[1];
  if (!username || isRateLimited()) return data;
  const user = await fetchGithubUser(username);
  if (user.status !== "ok") return data;
  return { ...data, github: user.user, repos: await fetchRepos(username) };
}

// ============================================================================
// LINKED ACCOUNTS — a portfolio whose owner linked GitHub and Google lists
// both public addresses in its config ("sources"). Visitors get one
// portfolio from both: the other half is loaded (capped at 2.5 s, so a slow
// store just leaves it out) and combined section by section, newest first.
// ============================================================================

const loadSource = (type, id) => (type === "gd" ? loadFromDrive(id) : loadFromGithub(id));

/** The other half of a linked portfolio, combined in. */
async function withLinkedSource(data) {
  const s = publicSources(data.resume);
  if (!s) return data;
  const self = data.source.type;
  const other = self === "gh" ? (s.drive ? { type: "gd", id: s.drive } : null) : s.github ? { type: "gh", id: s.github } : null;
  if (!other) return data;
  const loaded = await Promise.race([
    loadSource(other.type, other.id).catch(() => null),
    new Promise((r) => setTimeout(() => r(null), 2500)),
  ]);
  if (loaded?.status !== "ok" || !loaded.data.resume) return data;
  const o = loaded.data;
  const me = self === "gh" ? "github" : "google";
  const them = me === "github" ? "google" : "github";
  const { resume } = combineResumes([
    { store: me, resume: data.resume, updatedAt: data.source.updatedAt },
    { store: them, resume: o.resume, updatedAt: o.source.updatedAt },
  ], { resume: s.resume });
  const posts = combinePosts([{ store: me, posts: data.posts }, { store: them, posts: o.posts }], { posts: s.posts });
  const gh = self === "gh" ? data : o;
  return {
    ...data,
    resume,
    posts,
    contact: { inbox: [...data.contact.inbox, ...o.contact.inbox], passes: { ...o.contact.passes, ...data.contact.passes } },
    github: gh.github || data.github,
    repos: gh.repos?.length ? gh.repos : data.repos,
    source: { ...data.source, linked: other },
  };
}

/**
 * One store's published resume, read like a visitor does (for a linked
 * account's editor). null when there is none; throws when it couldn't be read,
 * so "couldn't read" is never taken for "nothing there".
 */
export async function publicResume(type, id) {
  const r = await loadSource(type, id);
  if (r.status !== "ok" && r.status !== "notfound") throw new Error(r.message || "It couldn't be read right now.");
  if (r.status !== "ok" || !r.data.resume) return null;
  // The editor needs a tab's text itself, not the link visitors load it from
  const { resume } = r.data;
  await Promise.all((configOf(resume)?.tabs || []).map(async (tab) => {
    const name = String(tab?.url || "").split("/").pop();
    if (!TAB_FILE.test(name) || tab.url !== r.data.tabUrls?.[name]) return;
    const text = await fetchText(tab.url);
    if (text === null) throw new Error(`"${tab.label}" couldn't be read right now.`);
    tab.content = text;
    delete tab.url;
  }));
  return { resume, updatedAt: r.data.source.updatedAt };
}

// ============================================================================
// SNAPSHOTS (offline / rate-limited fallback)
// ============================================================================

function snapshotKey(type, id) {
  return `${SNAPSHOT_PREFIX}${type}-${id.toLowerCase()}`;
}

function readSnapshot(type, id) {
  try {
    return JSON.parse(localStorage.getItem(snapshotKey(type, id)) || "null");
  } catch {
    return null;
  }
}

function writeSnapshot(type, id, data) {
  const payload = JSON.stringify({ savedAt: Date.now(), data });
  try {
    localStorage.setItem(snapshotKey(type, id), payload);
  } catch {
    // Quota: drop other portfolios' snapshots and retry once
    try {
      Object.keys(localStorage)
        .filter((k) => k.startsWith(SNAPSHOT_PREFIX) && k !== snapshotKey(type, id))
        .forEach((k) => localStorage.removeItem(k));
      localStorage.setItem(snapshotKey(type, id), payload);
    } catch {
      /* give up silently */
    }
  }
}

// ============================================================================
// MAIN ENTRY
// ============================================================================

/**
 * @param {"gh"|"gd"|"auto"} source
 * @param {string} id
 * @param {{ force?: boolean }} opts
 * @returns {Promise<{status:"ok", data, offline?, savedAt?} | {status:"notfound", reason} |
 *   {status:"ratelimited", resetAt} | {status:"error", message, reason?} | {status:"invalid", error}>}
 */
export async function collectPortfolioData(source, id, { force = false } = {}) {
  debug("collect", source, id);
  const types = source === "auto" ? ["gh", "gd"] : [source];

  // Fresh snapshot → no network at all
  if (!force) {
    for (const type of types) {
      const snap = readSnapshot(type, id);
      if (snap && Date.now() - snap.savedAt < SNAPSHOT_TTL) return { status: "ok", data: snap.data, savedAt: snap.savedAt };
    }
  }

  let result;
  try {
    result = types[0] === "gd" ? await loadFromDrive(id) : await loadFromGithub(id);
    // Auto: a GitHub 404 for a Drive-shaped id → try Drive
    if (source === "auto" && result.status === "notfound" && DRIVE_ID.test(id)) {
      const drive = await loadFromDrive(id);
      if (drive.status === "ok") result = drive;
    }
    if (result.status === "ok" && result.data.source.type === "gd") {
      result.data = await attachGithubToDrive(result.data);
    }
    if (result.status === "ok") result.data = await withLinkedSource(result.data);
  } catch (e) {
    if (e.name === "ResumeParseError") return { status: "invalid", error: e };
    result = { status: "error", message: e.message || "Something went wrong while loading this portfolio." };
  }

  if (result.status === "ok") {
    writeSnapshot(result.data.source.type, id, result.data);
    rememberRecent(result.data);
    return result;
  }

  // Failure → fall back to any snapshot we have
  if (result.status === "ratelimited" || result.status === "error") {
    for (const type of types) {
      const snap = readSnapshot(type, id);
      if (snap) return { status: "ok", data: snap.data, offline: true, savedAt: snap.savedAt, resetAt: result.resetAt };
    }
  }
  return result;
}

// ============================================================================
// RECENT PORTFOLIOS (landing page)
// ============================================================================

function rememberRecent(data) {
  try {
    const name = data.resume?.basics?.name || data.github?.name || data.source.id;
    const entry = { type: data.source.type, id: data.source.id, name, at: Date.now() };
    const list = getRecent().filter((r) => !(r.type === entry.type && r.id.toLowerCase() === entry.id.toLowerCase()));
    localStorage.setItem(RECENT_KEY, JSON.stringify([entry, ...list].slice(0, 6)));
  } catch {
    /* ignore */
  }
}

export function getRecent() {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(list) ? list.filter((r) => r && r.id && r.type) : [];
  } catch {
    return [];
  }
}

export function clearRecent() {
  try {
    localStorage.removeItem(RECENT_KEY);
  } catch {
    /* ignore */
  }
}
