// ============================================================================
// STORAGE — where the signed-in owner's portfolio is saved. One interface,
// two places: GitHub gists (signed in with GitHub) or a Google Drive folder
// (signed in with Google), or both for an account that linked the two
// (account-link.js): then reads combine both and publishing writes to both.
// The editor only talks to this module.
//
//   session()                 → { provider, user, providers, account } | null
//   storage()                 → the backend for that session, or null
//   backend.findResume(file)  → { resume, source } | null
//   backend.readResume(src)   → { text, updatedAt }
//   backend.writeResume(src|null, content, file) → source
//   (both in the app's own form; resume-file.js turns it into the saved one)
//   (contact details "on request" are in what these read and take; they're kept
//   in a private file, and never written to the public one)
//   backend.uploadImage(src, name, dataUrl) → public image URL
//   backend.listPosts / readPost / writePost / deletePost
//   backend.saveDraft / loadDraft / clearDraft   (private, never public)
//   backend.forgetCache()     → drop cached copies so changes show now
//   backend.homePath(src?)    → this owner's portfolio address
// ============================================================================

import { BASE_PATH } from "./router.js";
import { toast } from "./utils.js";
import { parseResumeJson, publicResume, getResumeFilename } from "./data.js";
import {
  getToken, cachedUser, clearToken, listMyGists, getGist, createGist, updateGist, deleteGist, gistFileText, forgetCachedPortfolio,
} from "./github.js";
import {
  cachedGoogleUser, clearGoogle, driveRequest, DRIVE_UPLOAD, googleHome, setGoogleHome, getGoogleToken, renewGoogleToken,
} from "./google.js";
import {
  readCachedAccount, writeCachedAccount, normalizeRecord, mergeRecords, makeLinkedRecord, isLinked, recordMatches, publicSourcesOf,
} from "./account-link.js";
import { combineResumes, STORES, STORE_LABEL } from "./combine.js";
import { DRAFT_FILE, ACCOUNT_FILE, FOLLOWS_FILE, CONTACT_FILE, PASSES_FILE, INBOX_FILE, OLD_NAMES, PRIVATE_FILES, TAB_FILE, isContactFile } from "./files.js";
import { splitContact, joinContact, contactValues, onRequestOf } from "./contact.js";
import { pack, unpack, tabFilesOf, configOf, CONFIG_KEY } from "./resume-file.js";

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

/**
 * The saved form of each resume.json, as last read or written here (by gist or
 * file id): publishing compares with it, so only what was edited changes.
 * { saved: the parsed file, or null when it wasn't valid JSON; names: the gist's files }
 */
const lastSaved = new Map();

/** Uploaded images the old version used and the new one doesn't, by what `find` matches (a file name or id). */
function droppedImages(before, after, find) {
  const now = JSON.stringify(after);
  const used = [...JSON.stringify(before || {}).matchAll(find)].map((m) => m[1]);
  return [...new Set(used)].filter((x) => !now.includes(x));
}

/**
 * Who is signed in. Both providers can be at once; a linked account (one
 * person, both sign-ins) is shown as one, led by its "primary" identity.
 *   provider   "github" | "google": whose details lead
 *   providers  { github, google }: each signed-in identity, or null
 *   account    the linked account record, or null
 */
export function session() {
  const gh = getToken() ? cachedUser() : null;
  const g = cachedGoogleUser();
  if (!gh && !g) return null;
  const rec = readCachedAccount();
  const account = isLinked(rec) && recordMatches(rec, { githubLogin: gh?.login, googleEmail: g?.email }) ? rec : null;
  const providers = { github: gh ? { ...gh, provider: "github" } : null, google: g || null };
  let provider = gh ? "github" : "google";
  if (account && providers[account.prefs.primary]) provider = account.prefs.primary;
  return { provider, user: { ...providers[provider], provider, linked: Boolean(account) }, providers, account };
}

export function signOutAll() {
  clearToken();
  clearGoogle();
  writeCachedAccount(null);
}

/** Sign out of one provider only (a linked account stays linked). */
export function signOutOf(provider) {
  if (provider === "github") clearToken();
  else clearGoogle();
}

export function storage() {
  const s = session();
  if (!s) return null;
  if (s.account) return accountStore;
  return s.provider === "github" ? gistBackend : driveBackend;
}

/** "My portfolio" address for whoever is signed in ("" when not known yet). */
/** Whether a portfolio, by its GitHub name or Drive folder, belongs to who's signed in. Without a name: yes. */
export function isMine(id) {
  const s = session();
  const ids = [s?.user?.login, s?.providers?.github?.login, s?.account?.github?.login, s?.account?.google?.folderId, googleHome()];
  return !id || ids.some((x) => x && String(x).toLowerCase() === String(id).toLowerCase());
}

export function myPortfolioPath() {
  const s = session();
  if (s?.account) return accountStore.homePath();
  if (s?.provider === "github") return `${BASE_PATH}${encodeURIComponent(s.user.login)}`;
  if (s?.provider === "google") return googleHome() ? `${BASE_PATH}${googleHome()}` : "";
  return "";
}

// ============================================================================
// PRIVATE FILES — the draft, the account link, the followed blogs and the
// contact details that aren't public. The names and where they live: files.js. Older versions used other names (each
// in its own gist): those are still read, and replaced on the next save.
// ============================================================================

/** The most recently saved of several copies, by the time written in them. */
function newestCopy(texts) {
  const at = (t) => {
    try {
      const d = JSON.parse(t);
      return String(d?.updatedAt || d?.savedAt || "");
    } catch {
      return "";
    }
  };
  const [text] = texts.filter(Boolean).sort((a, b) => at(b).localeCompare(at(a)));
  return text ? { text } : null;
}

/** The private contact details saved in one store: contactValues(), {} when there are none. */
async function readContact(backend) {
  try {
    const found = await backend.readPrivate(CONTACT_FILE);
    return (found?.text && JSON.parse(found.text)?.values) || {};
  } catch (e) {
    // opening or publishing without them would lose them
    throw new Error(`Your private contact details couldn't be read from ${backend.label}: ${e.message}`);
  }
}

/** What the editor opens: the public resume with the owner's private details back in it. */
const withContact = async (backend, resume) => (onRequestOf(resume).length ? joinContact(resume, await readContact(backend)) : resume);

/**
 * Before publishing: the private details go to the private file first, so they
 * are never only in a public file that is about to lose them.
 * @param {object} full the editor's resume  @param {object|null} before the public file as last saved
 * @returns {{ resume: object, tidy: () => Promise<void> }} resume: the public
 *   one. tidy(): once that's saved, drops private copies no longer needed
 */
async function keepContact(backend, full, before) {
  const { resume, values } = splitContact(full);
  const marked = onRequestOf(resume);
  if (!marked.length && !onRequestOf(before).length) return { resume, tidy: async () => {} };
  const stored = await readContact(backend);
  const save = (v) => backend.writePrivate(CONTACT_FILE, json({ updatedAt: new Date().toISOString(), values: v }));
  const text = (v) => JSON.stringify(Object.keys(v).sort().map((k) => [k, v[k]]));
  // marked, but with no value here: the editor never had it (see save() in
  // edit/core.js, which unmarks what the owner cleared), so what's stored stays
  const wanted = { ...values };
  for (const k of marked) if (!wanted[k] && stored[k]) wanted[k] = stored[k];
  const first = { ...stored, ...wanted };
  if (text(first) !== text(stored)) await save(first);
  return {
    resume,
    tidy: async () => {
      if (text(wanted) === text(first)) return;
      // a private copy left behind does no harm: the portfolio is published
      await (Object.keys(wanted).length ? save(wanted) : backend.deletePrivate(CONTACT_FILE)).catch(() => null);
    },
  };
}

// ============================================================================
// GITHUB GISTS
// ============================================================================

/** A resume gist → the app's form of it, remembering the saved one. */
async function openResumeGist(gist, filename) {
  const names = Object.keys(gist.files);
  lastSaved.set(gist.id, { saved: null, names });
  const saved = parseResumeJson(await gistFileText(gist, filename));
  const texts = new Map(await Promise.all(tabFilesOf(saved).filter((f) => gist.files[f]).map(async (f) => {
    const text = await gistFileText(gist, f);
    if (text === null) throw new Error(`"${f}" couldn't be read from GitHub.`);
    return [f, text];
  })));
  lastSaved.set(gist.id, { saved, names });
  return unpack(saved, { strict: true, file: (name) => (texts.has(name) ? { content: texts.get(name) } : null) });
}

const isPrivateGist = (g) => !g.public && PRIVATE_FILES.some((name) => g.files[name]);

const gistBackend = {
  kind: "gist",
  label: "GitHub",

  async findResume(filename) {
    const gists = await listMyGists();
    // Visitors only see public gists: a secret one with the same file never wins over it
    const mine = gists.filter((g) => g.files[filename]);
    const gist = mine.find((g) => g.public) || mine[0];
    if (!gist) return null;
    const full = await getGist(gist.id);
    const resume = await withContact(this, await openResumeGist(full, filename));
    return {
      linked: Boolean(configOf(resume)?.sources),
      resume: withoutPublicSources(resume),
      source: { type: "gist", id: gist.id, filename, updatedAt: full.updated_at, url: full.html_url },
    };
  },

  async readResume(source) {
    const gist = await getGist(source.id);
    const opened = openResumeGist(gist, source.filename);
    opened.catch(() => null); // reported by read(), if it's needed
    await opened.catch((e) => { if (e.name !== "ResumeParseError") throw e; });
    return { updatedAt: gist.updated_at, read: async () => json(withoutPublicSources(await withContact(this, await opened))) };
  },

  async writeResume(source, content, filename) {
    const now = new Date().toISOString();
    const write = ({ resume, files }, name) => ({ [name]: { content: json(resume) }, ...Object.fromEntries(Object.entries(files).map(([f, text]) => [f, { content: text }])) });
    if (source) {
      if (!lastSaved.has(source.id)) await openResumeGist(await getGist(source.id), source.filename);
      const { saved: before, names } = lastSaved.get(source.id);
      const { resume, tidy } = await keepContact(this, JSON.parse(content), before);
      const packed = pack(resume, { before: before || {}, now });
      const files = write(packed, source.filename);
      // Files this publish leaves unused: a deleted or renamed tab's, a removed image's
      const images = droppedImages(before, packed.resume, /\/(portfolio-[\w-]+\.txt)/g);
      for (const old of names) if (!files[old] && (TAB_FILE.test(old) || images.includes(old))) files[old] = null;
      const saved = await updateGist(source.id, { files });
      lastSaved.set(source.id, { saved: packed.resume, names: Object.keys(saved.files || files) });
      await tidy();
      return { ...source, updatedAt: saved.updated_at };
    }
    const { resume, tidy } = await keepContact(this, JSON.parse(content), null);
    const packed = pack(resume, { now });
    const gist = await createGist({ description: "My resume", files: write(packed, filename), isPublic: true });
    lastSaved.set(gist.id, { saved: packed.resume, names: Object.keys(gist.files || {}) });
    await tidy();
    return { type: "gist", id: gist.id, filename, updatedAt: gist.updated_at, url: gist.html_url };
  },

  /**
   * GitHub keeps every version of a gist, for anyone to read. This moves the
   * portfolio, as it is now, to a new gist and deletes the old one with its
   * history. Links to its own files (images) follow.
   * @param {object} source  @param {string} content what the editor has, as JSON
   * @returns {{ source, relink: (text: string) => string }} relink: points links in a text to the new gist
   */
  async replaceGist(source, content) {
    const old = await getGist(source.id);
    const texts = {};
    for (const name of Object.keys(old.files)) {
      texts[name] = await gistFileText(old, name);
      if (texts[name] === null) throw new Error(`"${name}" couldn't be read from GitHub. Nothing was changed.`);
    }
    const saved = parseResumeJson(texts[source.filename]);
    if (Object.keys(contactValues(saved, onRequestOf(saved))).length) throw new Error("Publish first: the current version still has the detail in it.");
    // a link names the version of the file it shows, which may not be the last one
    const LINK = new RegExp(`https://gist\\.githubusercontent\\.com/[^/"\\s]+/${source.id}/raw/(?:[0-9a-f]+/)?([^"?#\\s\\\\)]+)`, "g");
    const names = new Map();
    for (const [url, file] of `${texts[source.filename]}\n${content}`.matchAll(LINK)) {
      if (names.has(url) || !(file in texts)) continue;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`"${file}" couldn't be read from GitHub. Nothing was changed.`);
      const text = await res.text();
      let name = file;
      const taken = [...names.values()];
      for (let n = 2; taken.includes(name) && texts[name] !== text; n++) name = file.replace(/(\.\w+)?$/, `-${n}$1`);
      texts[name] = text;
      names.set(url, name);
    }
    const made = await createGist({ description: old.description || "My resume", files: Object.fromEntries(Object.entries(texts).map(([n, text]) => [n, { content: text }])), isPublic: old.public });
    const missing = Object.keys(texts).filter((n) => !made.files?.[n]?.raw_url);
    if (missing.length) {
      await deleteGist(made.id).catch(() => null);
      throw new Error("GitHub didn't copy every file. Nothing was changed.");
    }
    const relink = (text) => text.replace(LINK, (url) => (names.has(url) ? made.files[names.get(url)].raw_url : url));
    const now = relink(texts[source.filename]);
    const done = now === texts[source.filename] ? made : await updateGist(made.id, { files: { [source.filename]: { content: now } } });
    await deleteGist(old.id);
    lastSaved.delete(old.id);
    lastSaved.set(made.id, { saved: parseResumeJson(now), names: Object.keys(texts) });
    return { source: { ...source, id: made.id, updatedAt: done.updated_at, url: made.html_url }, relink };
  },

  /** Gists only hold text: the image is stored as a data: URL in a .txt file. */
  async uploadImage(source, name, dataUrl) {
    const filename = `${name}.txt`;
    const saved = await updateGist(source.id, { files: { [filename]: { content: dataUrl } } });
    source.updatedAt = saved.updated_at;
    if (lastSaved.has(source.id)) lastSaved.get(source.id).names = Object.keys(saved.files || {});
    const raw = saved.files?.[filename]?.raw_url;
    if (!raw) throw new Error("GitHub didn't return a link for the uploaded image.");
    return raw;
  },

  async listPosts(resumeFile) {
    const gists = await listMyGists();
    return gists
      .filter((g) => Object.keys(g.files).some((f) => /\.md$/i.test(f)) && !g.files[resumeFile])
      .map((g) => {
        const filename = Object.keys(g.files).find((f) => /\.md$/i.test(f));
        return { gistId: g.id, filename, title: g.description || filename.replace(/\.md$/i, ""), updatedAt: g.updated_at, isPublic: g.public, url: g.html_url, loaded: false };
      });
  },

  async readPost(post) {
    const gist = await getGist(post.gistId);
    return { text: (await gistFileText(gist, post.filename)) || "", createdAt: gist.created_at, updatedAt: gist.updated_at };
  },

  async writePost(post, { title, filename, content, isPublic }) {
    if (post?.gistId) {
      const saved = await updateGist(post.gistId, { description: title, files: { [post.filename]: { content } } });
      return { gistId: post.gistId, filename: post.filename, updatedAt: saved.updated_at };
    }
    const gist = await createGist({ description: title, files: { [filename]: { content } }, isPublic });
    return { gistId: gist.id, filename, url: gist.html_url, isPublic: gist.public, updatedAt: gist.updated_at };
  },

  deletePost: (post) => deleteGist(post.gistId),

  postNoun: "gist",
  canBePrivate: true,

  /** Public files for contact requests and passes: a gist of their own. null takes one out. */
  async writeContactFiles(files) {
    const home = (await listMyGists()).find((g) => g.public && Object.keys(g.files).some(isContactFile));
    const next = Object.fromEntries(Object.entries(files).filter(([name, text]) => text !== null || home?.files[name]).map(([name, text]) => [name, text === null ? null : { content: text }]));
    if (!Object.keys(next).length) return;
    if (!home) return void (await createGist({ description: "mz-portfolio: contact requests and private links (encrypted)", files: next, isPublic: true }));
    const left = Object.keys(home.files).some((name) => next[name] !== null) || Object.values(next).some(Boolean);
    await (left ? updateGist(home.id, { files: next }) : deleteGist(home.id));
  },

  async readInbox() {
    const home = (await listMyGists()).find((g) => g.public && g.files[INBOX_FILE]);
    return home ? gistFileText(await getGist(home.id), INBOX_FILE) : null;
  },

  // Private files: together in one secret gist (unlisted, never shown on the portfolio)
  async writePrivate(name, content) {
    const gists = await listMyGists();
    const home = gists.find((g) => isPrivateGist(g) && g.files[name]) || gists.find(isPrivateGist);
    const files = { [name]: { content } };
    if (home) await updateGist(home.id, { files });
    else await createGist({ description: "mz-portfolio private files (draft, account link, followed blogs)", files, isPublic: false });
    await this.dropPrivate(gists, OLD_NAMES[name]);
  },

  async readPrivate(name) {
    const found = (await listMyGists()).filter((g) => !g.public && (g.files[name] || g.files[OLD_NAMES[name]]));
    return newestCopy(await Promise.all(found.map(async (g) => gistFileText(await getGist(g.id), g.files[name] ? name : OLD_NAMES[name]))));
  },

  async deletePrivate(name) {
    const gists = await listMyGists();
    await this.dropPrivate(gists, name);
    await this.dropPrivate(gists, OLD_NAMES[name]);
  },

  /** Takes one file out; the gist goes with its last file, never with others still in it. */
  async dropPrivate(gists, name) {
    await Promise.all(gists.filter((g) => !g.public && g.files[name]).map((g) =>
      (Object.keys(g.files).length > 1 ? updateGist(g.id, { files: { [name]: null } }) : deleteGist(g.id))));
  },

  saveDraft(content) {
    return this.writePrivate(DRAFT_FILE, content);
  },
  loadDraft() {
    return this.readPrivate(DRAFT_FILE);
  },
  clearDraft() {
    return this.deletePrivate(DRAFT_FILE);
  },

  forgetCache() {
    const s = session();
    if (s?.provider === "github") forgetCachedPortfolio(s.user.login);
  },

  homePath() {
    const s = session();
    return s ? `${BASE_PATH}${encodeURIComponent(s.user.login)}` : BASE_PATH;
  },

  /** Is this rendered portfolio (view-model source) the signed-in owner's? */
  owns(vmSource) {
    const s = session();
    return s?.provider === "github" && vmSource.type === "gh" && String(vmSource.id).toLowerCase() === s.user.login.toLowerCase();
  },
};

// ============================================================================
// GOOGLE DRIVE
// A folder "mz-portfolio" (shared: anyone with the link can view) holds
// resume.json, posts (.md) and images. The private draft lives in the app's
// hidden appDataFolder. Files are found by appProperties, so renaming or
// moving them in Drive doesn't lose them.
// ============================================================================

const FOLDER_MIME = "application/vnd.google-apps.folder";
const q = (s) => encodeURIComponent(s);
const FILE_FIELDS = "id,name,mimeType,modifiedTime,createdTime,parents,webViewLink";

/** Multipart upload: metadata + content in one request. */
function multipart(metadata, content, type = "application/json") {
  const boundary = `mz${Math.random().toString(36).slice(2)}`;
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
    `--${boundary}\r\nContent-Type: ${type}\r\n\r\n`,
    content,
    `\r\n--${boundary}--`,
  ]);
  return { body, headers: { "Content-Type": `multipart/related; boundary=${boundary}` } };
}

async function driveCreate(metadata, content, type) {
  const { body, headers } = multipart(metadata, content, type);
  return driveRequest(`${DRIVE_UPLOAD}/files?uploadType=multipart&fields=${q(FILE_FIELDS)}`, { method: "POST", body, headers });
}

async function driveUpdate(id, content, type = "application/json") {
  return driveRequest(`${DRIVE_UPLOAD}/files/${id}?uploadType=media&fields=${q(FILE_FIELDS)}`, { method: "PATCH", body: content, headers: { "Content-Type": type } });
}

async function driveFind(query, { space = "drive", fields = FILE_FIELDS } = {}) {
  const res = await driveRequest(`/files?q=${q(`${query} and trashed = false`)}&spaces=${space}&fields=${q(`files(${fields})`)}&pageSize=100&orderBy=modifiedTime desc`);
  return res.files || [];
}

const tagged = (value) => `appProperties has { key='mzPortfolio' and value='${value}' }`;
const download = (id) => driveRequest(`/files/${id}?alt=media`, { raw: true });

async function makeFolderPublic(folderId) {
  await driveRequest(`/files/${folderId}/permissions`, {
    method: "POST",
    body: JSON.stringify({ type: "anyone", role: "reader" }),
    headers: { "Content-Type": "application/json" },
  });
}

/** data: URL → Blob (images are resized in the browser before upload). */
function dataUrlToBlob(dataUrl) {
  const [head, b64] = dataUrl.split(",");
  const type = head.match(/data:([^;]+)/)?.[1] || "image/jpeg";
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type });
}

/** The tab files in the portfolio folder: name → file id. */
async function driveTabs(folderId) {
  const files = folderId ? await driveFind(`'${folderId}' in parents and ${tagged("tab")}`) : [];
  return new Map(files.map((f) => [f.name, f.id]));
}

/** resume.json in Drive → the app's form of it, remembering the saved one. */
async function openResumeFile(id, folderId) {
  lastSaved.set(id, { saved: null });
  const saved = parseResumeJson(await download(id));
  const names = tabFilesOf(saved);
  const ids = names.length ? await driveTabs(folderId) : new Map();
  const texts = new Map(await Promise.all(names.filter((n) => ids.has(n)).map(async (n) => [n, await download(ids.get(n))])));
  lastSaved.set(id, { saved });
  return unpack(saved, { strict: true, file: (name) => (texts.has(name) ? { content: texts.get(name) } : null) });
}

/** Writes the tab files beside resume.json. Returns the ones no longer used, to delete once resume.json is saved. */
async function writeDriveTabs(folderId, files, before) {
  if (!Object.keys(files).length && !tabFilesOf(before).length) return [];
  const ids = await driveTabs(folderId);
  await Promise.all(Object.entries(files).map(([name, text]) => (ids.has(name)
    ? driveUpdate(ids.get(name), text, "text/plain")
    : driveCreate({ name, parents: [folderId], mimeType: "text/plain", appProperties: { mzPortfolio: "tab" } }, text, "text/plain"))));
  return [...ids].filter(([name]) => !(name in files)).map(([, id]) => id);
}

/** The portfolio's folder, or "" when there's none in this Drive. This browser may not know it yet. */
async function homeFolder() {
  if (!googleHome()) {
    const [file] = await driveFind(tagged("resume"));
    if (file?.parents?.[0]) setGoogleHome(file.parents[0]);
  }
  return googleHome() || "";
}

const driveBackend = {
  kind: "drive",
  label: "Google Drive",

  async findResume(filename) {
    const [file] = await driveFind(tagged("resume"));
    if (!file) return null;
    const folderId = file.parents?.[0] || "";
    setGoogleHome(folderId);
    const resume = await withContact(this, await openResumeFile(file.id, folderId));
    return {
      linked: Boolean(configOf(resume)?.sources),
      resume: withoutPublicSources(resume),
      source: { type: "drive", id: file.id, folderId, filename: file.name || filename, updatedAt: file.modifiedTime, url: file.webViewLink },
    };
  },

  async readResume(source) {
    const meta = await driveRequest(`/files/${source.id}?fields=modifiedTime`);
    return { updatedAt: meta.modifiedTime, read: async () => json(withoutPublicSources(await withContact(this, await openResumeFile(source.id, source.folderId)))) };
  },

  async writeResume(source, content, filename) {
    const now = new Date().toISOString();
    if (source) {
      if (!lastSaved.has(source.id)) await openResumeFile(source.id, source.folderId);
      const before = lastSaved.get(source.id).saved || {};
      const { resume, tidy } = await keepContact(this, JSON.parse(content), before);
      const packed = pack(resume, { before, now, inlineTabs: !source.folderId });
      const unused = await writeDriveTabs(source.folderId, packed.files, before);
      const saved = await driveUpdate(source.id, json(packed.resume));
      lastSaved.set(source.id, { saved: packed.resume });
      await tidy();
      await Promise.all(unused.map((id) => driveRequest(`/files/${id}`, { method: "DELETE" }).catch(() => null)));
      // Images no longer used go to the Drive trash, where they can still be brought back
      await Promise.all(droppedImages(before, packed.resume, /lh3\.googleusercontent\.com\/d\/([\w-]+)/g).map((id) =>
        driveRequest(`/files/${id}`, { method: "PATCH", body: JSON.stringify({ trashed: true }), headers: { "Content-Type": "application/json" } }).catch(() => null)));
      return { ...source, updatedAt: saved.modifiedTime };
    }
    // First publish: a shared folder with the resume inside
    const folder = await driveRequest(`/files?fields=${q(FILE_FIELDS)}`, {
      method: "POST",
      body: JSON.stringify({ name: "mz-portfolio", mimeType: FOLDER_MIME, appProperties: { mzPortfolio: "folder" } }),
      headers: { "Content-Type": "application/json" },
    });
    await makeFolderPublic(folder.id);
    const { resume, tidy } = await keepContact(this, JSON.parse(content), null);
    const packed = pack(resume, { now });
    await writeDriveTabs(folder.id, packed.files, null);
    const file = await driveCreate({ name: filename, parents: [folder.id], mimeType: "application/json", appProperties: { mzPortfolio: "resume" } }, json(packed.resume));
    lastSaved.set(file.id, { saved: packed.resume });
    await tidy();
    setGoogleHome(folder.id);
    return { type: "drive", id: file.id, folderId: folder.id, filename, updatedAt: file.modifiedTime, url: file.webViewLink };
  },

  /**
   * A real image file in the folder; a new file per upload so no cache shows the
   * old one. The old one stays until a publish stops using it (writeResume): what
   * visitors see now, or another project, may still show it.
   */
  async uploadImage(source, name, dataUrl) {
    const blob = dataUrlToBlob(dataUrl);
    const ext = blob.type.split("/")[1]?.replace("jpeg", "jpg") || "img";
    const file = await driveCreate({ name: `${name}.${ext}`, parents: [source.folderId], appProperties: { mzPortfolio: `image-${name}` } }, blob, blob.type);
    return `https://lh3.googleusercontent.com/d/${file.id}`;
  },

  async listPosts() {
    const folderId = googleHome();
    if (!folderId) return [];
    const files = await driveFind(`'${folderId}' in parents and ${tagged("post")}`);
    return files.map((f) => ({ gistId: f.id, filename: f.name, title: f.name.replace(/\.md$/i, ""), updatedAt: f.modifiedTime, isPublic: true, url: f.webViewLink, loaded: false }));
  },

  async readPost(post) {
    const meta = await driveRequest(`/files/${post.gistId}?fields=createdTime,modifiedTime`);
    return { text: (await download(post.gistId)) || "", createdAt: meta.createdTime, updatedAt: meta.modifiedTime };
  },

  async writePost(post, { filename, content }) {
    if (post?.gistId) {
      const saved = await driveUpdate(post.gistId, content, "text/markdown");
      return { gistId: post.gistId, filename: post.filename, updatedAt: saved.modifiedTime };
    }
    const folderId = googleHome();
    if (!folderId) throw new Error("Publish your portfolio once before adding posts.");
    const file = await driveCreate({ name: filename, parents: [folderId], mimeType: "text/markdown", appProperties: { mzPortfolio: "post" } }, content, "text/markdown");
    return { gistId: file.id, filename, url: file.webViewLink, isPublic: true, updatedAt: file.modifiedTime };
  },

  deletePost: (post) => driveRequest(`/files/${post.gistId}`, { method: "DELETE" }),

  postNoun: "file in your Drive folder",
  canBePrivate: false,

  /** Public files for contact requests and passes, in the portfolio's folder. null takes one out. */
  async writeContactFiles(files) {
    const folder = await homeFolder();
    if (!folder && Object.values(files).every((text) => text === null)) return; // nothing of ours here to take out
    if (!folder) throw new Error("Publish your portfolio once first.");
    const there = await driveFind(`'${folder}' in parents and ${tagged("contact")}`, { fields: "id,name" });
    await Promise.all(Object.entries(files).map(([name, text]) => {
      const f = there.find((x) => x.name === name);
      if (text === null) return f ? driveRequest(`/files/${f.id}`, { method: "DELETE" }) : null;
      return f ? driveUpdate(f.id, text, "text/plain") : driveCreate({ name, parents: [folder], mimeType: "text/plain", appProperties: { mzPortfolio: "contact" } }, text, "text/plain");
    }));
  },

  async readInbox() {
    const folder = await homeFolder();
    const [f] = folder ? await driveFind(`'${folder}' in parents and ${tagged("contact")} and name = '${INBOX_FILE}'`, { fields: "id" }) : [];
    return f ? download(f.id) : null;
  },

  // Private files live in the app's hidden folder (only this app can read it)
  async writePrivate(name, content) {
    const [existing] = await driveFind(`name = '${name}'`, { space: "appDataFolder", fields: "id" });
    if (existing) await driveUpdate(existing.id, content);
    else await driveCreate({ name, parents: ["appDataFolder"], mimeType: "application/json" }, content);
    await this.dropPrivate(OLD_NAMES[name]);
  },

  async readPrivate(name) {
    const found = await driveFind([name, OLD_NAMES[name]].filter(Boolean).map((n) => `name = '${n}'`).join(" or ").replace(/^(.* or .*)$/, "($1)"), { space: "appDataFolder", fields: "id" });
    return newestCopy(await Promise.all(found.map((f) => download(f.id))));
  },

  async deletePrivate(name) {
    await this.dropPrivate(name);
    await this.dropPrivate(OLD_NAMES[name]);
  },

  async dropPrivate(name) {
    if (!name) return;
    const files = await driveFind(`name = '${name}'`, { space: "appDataFolder", fields: "id" });
    await Promise.all(files.map((f) => driveRequest(`/files/${f.id}`, { method: "DELETE" })));
  },

  saveDraft(content) {
    return this.writePrivate(DRAFT_FILE, content);
  },
  loadDraft() {
    return this.readPrivate(DRAFT_FILE);
  },
  clearDraft() {
    return this.deletePrivate(DRAFT_FILE);
  },

  forgetCache() {
    const id = googleHome();
    if (id) forgetCachedPortfolio(id);
  },

  homePath(source) {
    const id = source?.folderId || googleHome();
    return id ? `${BASE_PATH}${id}` : BASE_PATH;
  },

  owns(vmSource) {
    const s = session();
    return s?.provider === "google" && vmSource.type === "gd" && !!googleHome() && vmSource.id === googleHome();
  },
};

// ============================================================================
// LINKED ACCOUNT — GitHub and Google as one. Reads combine both stores (a
// store this device isn't signed in to is read like a visitor reads it);
// writes go to the stores the owner chose, among those signed in here.
// ============================================================================

const BACKENDS = { github: gistBackend, google: driveBackend };
const hasToken = (store) => (store === "github" ? Boolean(getToken()) : Boolean(getGoogleToken()));
const linkedAccount = () => session()?.account || null;
const prefs = () => linkedAccount()?.prefs;

/** The store a new post / image goes to: the chosen one, else the primary, among those signed in here. */
function writeTarget(pref) {
  const p = prefs();
  const order = [pref, p?.primary, ...STORES].filter(Boolean);
  return order.find((s) => hasToken(s)) || null;
}

const stamp = (stamps) => STORES.map((s) => stamps?.[s] || "").join("|");

/** The published config names both addresses, so visitors of either get the combined portfolio. */
function withPublicSources(content, account) {
  const sources = publicSourcesOf(account);
  if (!sources) return content;
  try {
    const resume = JSON.parse(content);
    resume.meta ||= {};
    if (!configOf(resume)) resume.meta[CONFIG_KEY] = {};
    configOf(resume).sources = sources;
    return json(resume);
  } catch {
    return content;
  }
}

/** The editor never sees "sources": it's written on publish from Account settings. */
function withoutPublicSources(resume) {
  const c = configOf(resume);
  if (c) delete c.sources;
  return resume;
}

const accountStore = {
  kind: "account",
  get label() {
    const p = prefs();
    const to = p?.publishTo === "both" ? STORES : [p?.publishTo || "github"];
    return to.map((s) => STORE_LABEL[s]).join(" and ");
  },

  async findResume(filename) {
    const account = linkedAccount();
    const parts = await Promise.all(STORES.map(async (store) => {
      if (hasToken(store)) {
        try {
          const found = await BACKENDS[store].findResume(filename);
          return { store, resume: found?.resume || null, linked: Boolean(found?.linked), updatedAt: found?.source.updatedAt || "", source: found?.source || null };
        } catch (e) {
          // Still signed in, so this copy is there but unreadable. Editing without
          // it would publish a portfolio with its parts missing: stop here.
          if (hasToken(store)) throw new Error(`Your copy on ${STORE_LABEL[store]} couldn't be read: ${e.message}`);
        }
      }
      try {
        const id = store === "github" ? account.github.login : account.google.folderId;
        const pub = id ? await publicResume(store === "github" ? "gh" : "gd", id) : null;
        return { store, resume: pub?.resume || null, updatedAt: pub?.updatedAt || "", source: null };
      } catch (e) {
        return { store, resume: null, updatedAt: "", source: null, error: e };
      }
    }));
    if (!parts.some((p) => p.resume)) {
      const failed = parts.find((p) => p.error);
      if (failed) throw new Error(`Your copy on ${STORE_LABEL[failed.store]} couldn't be read: ${failed.error.message}`);
      return null;
    }
    const { resume, origins } = combineResumes(parts, account.prefs.sources);
    // private details may be in only one of the accounts, or not readable from this device in the other
    for (const p of [...parts].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))) if (p.resume) joinContact(resume, contactValues(p.resume));
    const stamps = Object.fromEntries(parts.map((p) => [p.store, p.updatedAt]));
    return {
      resume: withoutPublicSources(resume),
      origins,
      source: { type: "account", filename, parts: Object.fromEntries(parts.map((p) => [p.store, p.source])), stamps, updatedAt: stamp(stamps) },
    };
  },

  /** For "changed elsewhere" checks: the combined version and its stamp. */
  async readResume(source) {
    const found = await this.findResume(source.filename);
    return { updatedAt: found?.source.updatedAt || "", read: async () => json(found?.resume || {}) };
  },

  async writeResume(source, content, filename) {
    let account = linkedAccount();
    const p = account.prefs;
    const parts = { ...(source?.parts || {}) };
    const stamps = { ...(source?.stamps || {}) };
    const exists = (s) => Boolean(parts[s] || stamps[s]);
    // "Both" updates the copies that exist; a new copy is only made on purpose
    // (Account settings → Create a copy), never as a side effect of publishing.
    // With no copy anywhere yet, the first publish goes to the primary store.
    let targets = p.publishTo === "both" ? STORES.filter(exists) : [p.publishTo];
    if (!targets.length) targets = [writeTarget(p.primary) || p.primary];
    // Drive first: a new Drive folder's address then goes into what GitHub gets
    targets = ["google", "github"].filter((s) => targets.includes(s));
    const skipped = [];
    for (const store of targets) {
      if (!hasToken(store)) {
        skipped.push(store);
        continue;
      }
      // Read as a visitor when the editor opened (its sign-in had run out) and signed
      // in since: find that copy now. Writing without it would start a second one.
      if (!parts[store]) {
        parts[store] = (await BACKENDS[store].findResume(filename))?.source || null;
        if (parts[store] && !source) throw new Error(`You already have a portfolio on ${STORE_LABEL[store]}. Reload the page to edit it.`);
      }
      const saved = await BACKENDS[store].writeResume(parts[store], withPublicSources(content, account), filename);
      parts[store] = saved;
      stamps[store] = saved.updatedAt;
      if (store === "google" && saved.folderId && saved.folderId !== account.google.folderId) {
        account = await saveAccount({ ...account, google: { ...account.google, folderId: saved.folderId } });
      }
    }
    if (skipped.length) toast(`Not published to ${skipped.map((s) => STORE_LABEL[s]).join(" or ")} from this device: sign in with it again (Account settings) to keep it up to date.`);
    return { type: "account", filename, parts, stamps, updatedAt: stamp(stamps) };
  },

  /** The copies that weren't just published to, and may still have these details in public. */
  copiesWith(source, keys) {
    if (!keys.length) return [];
    const p = prefs();
    return STORES.filter((s) => source.stamps?.[s] && (p.publishTo !== "both" && p.publishTo !== s || !hasToken(s)))
      .filter((s) => {
        const saved = lastSaved.get(source.parts?.[s]?.id)?.saved;
        return !saved || Object.keys(contactValues(saved, keys)).length;
      }).map((s) => STORE_LABEL[s]);
  },

  /** The Drive copy shows images from the gist too: it gets the new links. */
  async replaceGist(source, content) {
    const made = await gistBackend.replaceGist(source.parts.github, content);
    const parts = { ...source.parts, github: made.source };
    const now = made.relink(content);
    if (parts.google && hasToken("google") && now !== content) parts.google = await driveBackend.writeResume(parts.google, withPublicSources(now, linkedAccount()), source.filename);
    const stamps = { ...source.stamps, github: parts.github.updatedAt, ...(parts.google ? { google: parts.google.updatedAt } : {}) };
    return { source: { ...source, parts, stamps, updatedAt: stamp(stamps) }, relink: made.relink };
  },

  async uploadImage(source, name, dataUrl) {
    const store = writeTarget(prefs()?.imagesTo);
    if (!store) throw new Error("Sign in again to upload images.");
    // An upload changes the gist's own time: keep the stamps in step, or the next
    // publish would think the portfolio was changed somewhere else
    const upload = async (to) => {
      const url = await BACKENDS[to].uploadImage(source.parts[to], name, dataUrl);
      source.stamps = { ...source.stamps, [to]: source.parts[to].updatedAt };
      source.updatedAt = stamp(source.stamps);
      return url;
    };
    const part = source?.parts?.[store];
    // That store has no portfolio yet: images go where the portfolio already is
    if (!part) {
      const other = STORES.find((s) => s !== store && hasToken(s) && source?.parts?.[s]);
      if (!other) throw new Error("Publish your portfolio once before adding images.");
      return upload(other);
    }
    return upload(store);
  },

  async listPosts(resumeFile) {
    const lists = await Promise.all(STORES.filter(hasToken).map(async (store) => {
      try {
        return (await BACKENDS[store].listPosts(resumeFile)).map((post) => ({ ...post, store }));
      } catch {
        return [];
      }
    }));
    return lists.flat();
  },

  readPost: (post) => BACKENDS[post.store || writeTarget()]?.readPost(post),

  async writePost(post, fields) {
    const store = post?.store && hasToken(post.store) ? post.store : writeTarget(prefs()?.newPostsTo);
    if (!store) throw new Error("Sign in again to save posts.");
    return { ...(await BACKENDS[store].writePost(post?.store === store ? post : null, fields)), store };
  },

  deletePost(post) {
    if (!hasToken(post.store)) throw new Error(`Sign in with ${STORE_LABEL[post.store]} to delete this post.`);
    return BACKENDS[post.store].deletePost(post);
  },

  get postNoun() {
    return BACKENDS[writeTarget(prefs()?.newPostsTo) || "github"].postNoun;
  },
  get canBePrivate() {
    return BACKENDS[writeTarget(prefs()?.newPostsTo) || "github"].canBePrivate;
  },

  // The draft is kept in the primary store (or whichever is signed in here)
  get draftLabel() {
    return STORE_LABEL[writeTarget()];
  },
  saveDraft: (content) => BACKENDS[writeTarget()].saveDraft(content),
  loadDraft: () => BACKENDS[writeTarget()].loadDraft(),
  clearDraft: () => Promise.all(STORES.filter(hasToken).map((s) => BACKENDS[s].clearDraft().catch(() => null))),

  forgetCache() {
    const a = linkedAccount();
    if (a?.github?.login) forgetCachedPortfolio(a.github.login);
    if (a?.google?.folderId) forgetCachedPortfolio(a.google.folderId);
  },

  /** The primary address (GitHub's, or the Drive folder's). */
  homePath() {
    const a = linkedAccount();
    const drive = a?.google?.folderId ? `${BASE_PATH}${a.google.folderId}` : "";
    const gh = a?.github?.login ? `${BASE_PATH}${encodeURIComponent(a.github.login)}` : "";
    return (a?.prefs.primary === "google" ? drive || gh : gh || drive) || BASE_PATH;
  },

  /** Either address of this account is "mine". */
  owns(vmSource) {
    const a = linkedAccount();
    if (!a) return false;
    if (vmSource.type === "gh") return String(vmSource.id).toLowerCase() === a.github.login.toLowerCase();
    if (vmSource.type === "gd") return Boolean(a.google.folderId) && vmSource.id === a.google.folderId;
    return false;
  },
};

// ============================================================================
// THE LINK RECORD — read and written in each signed-in store's private file
// ============================================================================

async function readRecordFrom(store) {
  try {
    const found = await BACKENDS[store].readPrivate(ACCOUNT_FILE);
    return found?.text ? normalizeRecord(JSON.parse(found.text)) : null;
  } catch {
    return null;
  }
}

/** Saves the record to every store signed in here, and to this device. Returns it. */
export async function saveAccount(rec) {
  const record = { ...rec, updatedAt: new Date().toISOString() };
  const content = `${JSON.stringify(record, null, 2)}\n`;
  await Promise.all(STORES.filter(hasToken).map((s) =>
    BACKENDS[s].writePrivate(ACCOUNT_FILE, content).catch(() => null)));
  writeCachedAccount(record);
  return record;
}

/**
 * After a sign-in: reads the link from each signed-in store, so a person who
 * linked on another device gets their one account here too.
 * Returns the linked record for whoever is signed in, or null.
 */
export async function refreshAccount() {
  const gh = getToken() ? cachedUser() : null;
  const g = cachedGoogleUser();
  const who = { githubLogin: gh?.login, googleEmail: g?.email };
  const copies = await Promise.all(STORES.filter(hasToken).map(readRecordFrom));
  let rec = copies.reduce((a, b) => mergeRecords(a, b), null);
  // A record in one store that names someone else signed in to the other: not this person's link
  if (rec && gh && rec.github && rec.github.login.toLowerCase() !== gh.login.toLowerCase()) rec = null;
  if (rec && g && rec.google && rec.google.email !== String(g.email || "").toLowerCase()) rec = null;
  if (rec && isLinked(rec) && recordMatches(rec, who)) {
    writeCachedAccount(rec);
    return rec;
  }
  const cached = readCachedAccount();
  if (cached && !recordMatches(cached, who)) writeCachedAccount(null); // another person's, on a shared device
  return null;
}

/** Both providers are signed in here: make them one account (works when both already have portfolios). */
export async function linkNow() {
  const gh = cachedUser();
  const g = cachedGoogleUser();
  if (!getToken() || !gh || !g) throw new Error("Sign in with both GitHub and Google to link them.");
  if (!googleHome()) await driveBackend.findResume(ACCOUNT_FILE).catch(() => null); // learns the Drive folder, if any
  const previous = (await Promise.all(STORES.map(readRecordFrom))).reduce((a, b) => mergeRecords(a, b), null);
  return saveAccount(makeLinkedRecord({
    github: { login: gh.login, id: gh.id },
    google: { email: g.email, folderId: googleHome() || "" },
    previous: previous && recordMatches(previous, { githubLogin: gh.login, googleEmail: g.email }) ? previous : null,
  }));
}

/** Changes account settings (prefs), saved everywhere. */
export async function updateAccountPrefs(patch) {
  const rec = readCachedAccount();
  if (!rec) return null;
  return saveAccount({ ...rec, prefs: { ...rec.prefs, ...patch, sources: { ...rec.prefs.sources, ...(patch.sources || {}) } } });
}

/** Separate the two again. Each keeps its own portfolio; the next publish stops combining them. */
export async function unlinkAccount() {
  await Promise.all(STORES.filter(hasToken).map((s) => BACKENDS[s].deletePrivate(ACCOUNT_FILE).catch(() => null)));
  writeCachedAccount(null);
}

/**
 * Starts a copy of the portfolio in a store that has none yet (e.g. a GitHub
 * portfolio gets a Google Drive copy: a new public "mz-portfolio" folder).
 * Done only from Account settings, on purpose. The other copy is then
 * republished so visitors of either address find both. Returns false when
 * that store already has a copy.
 */
export async function createCopyIn(store) {
  let account = readCachedAccount();
  if (!isLinked(account)) throw new Error("Link GitHub and Google first.");
  if (!hasToken(store)) throw new Error(`Sign in with ${STORE_LABEL[store]} on this device first.`);
  const filename = getResumeFilename();
  const found = await accountStore.findResume(filename);
  if (!found) throw new Error("Publish your portfolio once first.");
  const { parts, stamps } = found.source;
  if (parts[store] || stamps[store]) return false;
  const content = `${JSON.stringify(found.resume, null, 2)}\n`;
  const saved = await BACKENDS[store].writeResume(null, withPublicSources(content, account), filename);
  if (store === "google" && saved.folderId) account = await saveAccount({ ...account, google: { ...account.google, folderId: saved.folderId } });
  const other = STORES.find((s) => s !== store);
  if (parts[other] && hasToken(other)) await BACKENDS[other].writeResume(parts[other], withPublicSources(content, account), filename);
  accountStore.forgetCache();
  return true;
}

// ============================================================================
// FOLLOWED BLOGS, synced (optional): a private file in the signed-in person's
// own GitHub (secret gist) or Drive (app folder). See follow-sync.js.
// { enabled, blogs: [{ feed, name, blogUrl, added }], removed: { feed: time } }
// ============================================================================

/** The synced list from every signed-in store, combined; null when there is none. */
export async function readFollows() {
  const copies = await Promise.all(STORES.filter(hasToken).map(async (store) => {
    try {
      const found = await BACKENDS[store].readPrivate(FOLLOWS_FILE);
      return found?.text ? JSON.parse(found.text) : null;
    } catch {
      return null;
    }
  }));
  const found = copies.filter(Boolean);
  if (!found.length) return null;
  const blogs = new Map();
  const removed = {};
  for (const c of found) {
    for (const b of c.blogs || []) if (!blogs.has(b.feed) || b.added > blogs.get(b.feed).added) blogs.set(b.feed, b);
    for (const [feed, at] of Object.entries(c.removed || {})) if (!removed[feed] || at > removed[feed]) removed[feed] = at;
  }
  const newest = found.reduce((a, b) => (String(b.updatedAt) > String(a.updatedAt) ? b : a));
  return { enabled: Boolean(newest.enabled), blogs: [...blogs.values()], removed };
}

/** Saves the synced list to every signed-in store. */
export async function writeFollows(data) {
  const content = `${JSON.stringify({ ...data, updatedAt: new Date().toISOString() }, null, 2)}
`;
  await Promise.all(STORES.filter(hasToken).map((s) =>
    BACKENDS[s].writePrivate(FOLLOWS_FILE, content).catch(() => null)));
}

// ============================================================================
// CONTACT REQUESTS AND PASSES (contact-access.js): in every store of this
// account that's signed in here
// ============================================================================

/** The backends to write to: both of a linked account, else the one signed in. */
function myStores() {
  const s = session();
  if (!s) throw new Error("Sign in first.");
  const stores = (s.account ? STORES : [s.provider]).filter(hasToken);
  if (!stores.length) throw new Error("Your Google sign-in has run out. Sign in again, then try again.");
  return stores.map((x) => BACKENDS[x]);
}

/**
 * Google sign-ins last an hour, and taking a file out needs both accounts. Call
 * from a click, before anything else, so the small renewal window isn't blocked.
 */
export async function signInToBoth() {
  const a = linkedAccount();
  if (a && !getGoogleToken()) await renewGoogleToken({ hint: a.google.email });
}

/**
 * files: { name: text, or null to take it out }. Visitors look in both stores of
 * a linked account: one having a file is enough, but it's only out when it's out
 * of both, so then this throws unless both did it.
 */
export async function writeContactFiles(files) {
  const takesOut = Object.values(files).includes(null);
  const s = session();
  if (takesOut && s?.account && !STORES.every(hasToken)) throw new Error("Sign in to both GitHub and Google again first: it has to be taken out of both.");
  const done = await Promise.allSettled(myStores().map((b) => b.writeContactFiles(files)));
  storage()?.forgetCache();
  const failed = done.filter((d) => d.status === "rejected");
  if (failed.length && (takesOut || failed.length === done.length)) throw failed[0].reason;
}

/** The devices that take requests now. Throws when it couldn't be read. */
export async function readInbox() {
  const lists = await Promise.all(myStores().map(async (b) => JSON.parse((await b.readInbox()) || "null")?.devices || []));
  return [...new Map(lists.flat().filter((d) => d?.endpoint).map((d) => [d.id, d])).values()];
}

/** { passes, declined }: the newest copy. Throws when it couldn't be read, so passes are never lost by a save. */
export async function readPasses() {
  const copies = (await Promise.all(myStores().map((b) => b.readPrivate(PASSES_FILE)))).map((c) => (c?.text ? JSON.parse(c.text) : null)).filter(Boolean);
  const newest = copies.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
  return { passes: Array.isArray(newest?.passes) ? newest.passes : [], declined: Array.isArray(newest?.declined) ? newest.declined : [] };
}

export async function writePasses({ passes, declined }) {
  const content = json({ updatedAt: new Date().toISOString(), passes, declined });
  const done = await Promise.allSettled(myStores().map((b) => b.writePrivate(PASSES_FILE, content)));
  if (done.every((d) => d.status === "rejected")) throw done[0].reason;
}
