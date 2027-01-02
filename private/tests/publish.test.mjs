// What publishing keeps, and where a linked account writes (storage.js), with
// GitHub and Google Drive answered by a small in-memory stand-in.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const kept = new Map();
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k), key: (i) => [...kept.keys()][i], get length() { return kept.size; } };
globalThis.sessionStorage = globalThis.localStorage;
globalThis.location ??= { hostname: "localhost", pathname: "/", search: "", origin: "http://localhost", href: "http://localhost/", hash: "" };
globalThis.document ??= { querySelector: (s) => (s.includes("api-key") ? { content: "key" } : null), getElementById: () => null, createElement: () => ({ style: {}, setAttribute() {}, classList: { add() {}, remove() {} } }), body: { appendChild() {} }, documentElement: { dataset: {} }, addEventListener() {} };

const { prune, setConfigValue } = await import("../../public/scripts/editor-core.js");
const { normalizeConfig } = await import("../../public/scripts/config.js");
const { combineResumes } = await import("../../public/scripts/combine.js");
const { feedItems } = await import("../../public/scripts/subscriptions.js");
const { rssFeed } = await import("../services/post-meta.js");
const { storage, writeContactFiles } = await import("../../public/scripts/storage.js");

const KEY = "mz-portfolio-config";
const published = (config) => normalizeConfig(prune({ basics: { name: "A" }, meta: { [KEY]: config } }).meta || {}).config;

test("publish: hiding every contact detail stays hidden", () => {
  const root = {};
  setConfigValue(root, ["header", "links"], []);
  setConfigValue(root, ["header", "lines"], []);
  setConfigValue(root, ["header", "menu"], []);
  const c = published(root);
  assert.deepEqual([c.header.links, c.header.lines, c.header.menu], [[], [], []]);
  setConfigValue(root, ["header", "links"], undefined); // back to the default
  assert.deepEqual(published(root).header.links, ["email", "github", "linkedin"]);
});

test("publish: a tab with nothing in it yet is kept", () => {
  assert.deepEqual(published({ tabs: [{ label: "New", type: "markdown", content: "" }, { label: "B", type: "markdown", content: "x" }] }).tabs.map((t) => t.label), ["New", "B"]);
});

test("publish: empty text still means the default, and an empty config is dropped", () => {
  assert.equal(published({ text: { present: " " } }).text.present, "Present");
  assert.deepEqual(prune({ meta: { [KEY]: { text: { present: "" }, header: {} } } }), {});
  assert.deepEqual(prune({ meta: { [KEY]: [{ theme: { mode: "dark" } }] } }), { meta: { [KEY]: [{ theme: { mode: "dark" } }] } });
});

test("combine: an empty list in the newer copy's settings wins over the older copy's", () => {
  const part = (store, updatedAt, hide) => ({ store, updatedAt, resume: { meta: { [KEY]: { tabs: hide } } } });
  const { resume } = combineResumes([part("github", "2026-01-02", []), part("google", "2026-01-01", [{ label: "Old" }])]);
  assert.deepEqual(resume.meta[KEY].tabs, []);
});

test("service worker reads the feed like the page does", () => {
  const src = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
  const fn = src.slice(src.indexOf("function feedItems"), src.indexOf("async function checkSubscriptions"));
  const inWorker = vm.runInNewContext(`(${fn.trim()})`);
  const xml = rssFeed({ "a-b": { title: "A & <B>", description: "x", date: "2026-02-01", path: "s/a-b" } }, { origin: "https://e.com", user: "octo" });
  assert.deepEqual(JSON.parse(JSON.stringify(inWorker(xml))), feedItems(xml));
  assert.ok(!/Ã|Â|â€/.test(src), "sw.js has garbled characters");
});

// ---------- a linked account ----------
const FOLDER = "folder_1234567890";
let gist, drive, calls, driveDown;
const reply = (body, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
globalThis.fetch = async (url, { method = "GET", body } = {}) => {
  const u = new URL(url);
  const read = async () => (body instanceof Blob ? body.text() : body);
  calls.push(`${method} ${u.pathname}`);
  if (u.hostname === "api.github.com") {
    if (u.pathname === "/gists") return reply([gist]);
    if (method === "PATCH") {
      for (const [name, f] of Object.entries(JSON.parse(body).files)) gist.files[name] = { ...f, filename: name, raw_url: `https://gist.githubusercontent.com/x/${name}` };
      gist.updated_at = new Date(Date.parse(gist.updated_at) + 1000).toISOString();
    }
    return reply(gist);
  }
  if (u.hostname === "www.googleapis.com") {
    if (driveDown) return reply({ error: { message: "Drive is down" } }, 500);
    const file = { id: "file_1", name: "resume.json", modifiedTime: drive.modifiedTime, parents: [FOLDER], mimeType: "application/json" };
    if (u.pathname.endsWith(`/files/${FOLDER}`)) return reply({ id: FOLDER, name: "mz-portfolio", mimeType: "application/vnd.google-apps.folder" });
    if (u.searchParams.get("alt") === "media") return reply(drive.text);
    if (method === "PATCH") {
      drive = { text: await read(), modifiedTime: "2026-03-01T00:00:00.000Z" };
      return reply({ ...file, modifiedTime: drive.modifiedTime });
    }
    if (method === "GET") return reply(u.searchParams.get("q") ? { files: [file] } : file);
    return reply({ id: "file_2", parents: ["folder_other_12345"] });
  }
  return reply({}, 404);
};
const googleToken = (ms) => localStorage.setItem("mz-google-token", JSON.stringify({ token: "g", expiresAt: Date.now() + ms }));

beforeEach(() => {
  kept.clear();
  calls = [];
  driveDown = false;
  gist = { id: "g1", public: true, updated_at: "2026-01-02T00:00:00.000Z", html_url: "https://gist.github.com/g1", files: { "resume.json": { filename: "resume.json", content: JSON.stringify({ basics: { name: "A" } }), raw_url: "https://gist.githubusercontent.com/x/resume.json" } } };
  drive = { text: JSON.stringify({ basics: { name: "A" }, awards: [{ title: "Only in Drive" }] }), modifiedTime: "2026-01-01T00:00:00.000Z" };
  localStorage.setItem("mz-gh-token", "t");
  localStorage.setItem("mz-gh-user", JSON.stringify({ login: "octo" }));
  localStorage.setItem("mz-google-user", JSON.stringify({ email: "a@b.c", provider: "google" }));
  localStorage.setItem("mz-account", JSON.stringify({ v: 1, github: { login: "octo" }, google: { email: "a@b.c", folderId: FOLDER }, prefs: {}, updatedAt: "2026-01-01" }));
});

test("linked: Google renewed at publish writes the existing Drive file, never a second folder", async () => {
  googleToken(3_600_000);
  const found = await storage().findResume("resume.json");
  // as when the editor opened with that sign-in run out: read, but not as its owner
  const source = { ...found.source, parts: { ...found.source.parts, google: null } };
  calls = [];
  const saved = await storage().writeResume(source, JSON.stringify(found.resume), "resume.json");
  assert.equal(saved.parts.google.id, "file_1");
  assert.ok(!calls.some((c) => c.startsWith("POST") && c.includes("/files")), calls.join(", "));
});

test("linked: a copy that can't be read stops the editor instead of opening without it", async () => {
  googleToken(3_600_000);
  driveDown = true;
  await assert.rejects(storage().findResume("resume.json"), /Google Drive couldn't be read: Drive is down/);
});

test("linked: never published over a copy that turns out to exist", async () => {
  googleToken(3_600_000);
  await assert.rejects(storage().writeResume(null, "{}", "resume.json"), /already have a portfolio/);
});

test("linked: uploading an image isn't mistaken for a change made elsewhere", async () => {
  googleToken(3_600_000);
  const { source } = await storage().findResume("resume.json");
  await storage().uploadImage(source, "portfolio-photo", "data:image/png;base64,AAAA");
  assert.equal((await storage().readResume(source)).updatedAt, source.updatedAt);
});

test("GitHub: a secret gist with a resume.json never replaces the public one", async () => {
  localStorage.removeItem("mz-account");
  localStorage.removeItem("mz-google-user");
  const real = globalThis.fetch;
  const secret = { ...gist, id: "secret", public: false, updated_at: "2026-05-01T00:00:00.000Z" };
  globalThis.fetch = async (url, o) => (new URL(url).pathname === "/gists" ? reply([secret, gist]) : real(url, o));
  try {
    assert.equal((await storage().findResume("resume.json")).source.id, "g1");
  } finally {
    globalThis.fetch = real;
  }
});

test("linked: a private link can be ended when there's no portfolio in Drive, or this browser doesn't know its folder", async () => {
  const PASS = "portfolio-pass-0123456789abcdef01234567.txt";
  const real = globalThis.fetch;
  const withFiles = (files) => async (url, o = {}) => (new URL(url).hostname === "www.googleapis.com" && (o.method || "GET") === "GET" && new URL(url).searchParams.get("q")
    ? reply({ files: files(new URL(url).searchParams.get("q")) }) : real(url, o));
  const pass = () => (gist.files = { [PASS]: { filename: PASS, content: "sealed" } });
  try {
    pass();
    await assert.rejects(writeContactFiles({ [PASS]: null }), /Sign in to both/); // Google's hour is up
    assert.ok(!calls.some((c) => c.startsWith("DELETE")), "not taken out of one place only");
    googleToken(3_600_000);
    globalThis.fetch = withFiles(() => []);
    await writeContactFiles({ [PASS]: null });
    assert.ok(calls.includes("DELETE /gists/g1"), calls.join(", "));
    pass();
    calls = [];
    globalThis.fetch = withFiles((q) => (q.includes("in parents") ? [{ id: "pass_1", name: PASS }] : [{ id: "file_1", name: "resume.json", parents: [FOLDER] }]));
    await writeContactFiles({ [PASS]: null });
    assert.ok(calls.some((c) => c.startsWith("DELETE") && c.endsWith("/files/pass_1")), calls.join(", "));
  } finally {
    globalThis.fetch = real;
  }
});
