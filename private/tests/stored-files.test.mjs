// Which files the app keeps in someone's GitHub and Drive (AGENTS.md, Data rules).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

const kept = new Map();
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k), key: (i) => [...kept.keys()][i], get length() { return kept.size; } };
globalThis.location ??= { hostname: "localhost", pathname: "/", search: "", origin: "http://localhost", href: "http://localhost/", hash: "" };
const { storage } = await import("../../public/scripts/storage.js");
const { DRAFT_FILE, ACCOUNT_FILE, OLD_NAMES } = await import("../../public/scripts/files.js");

const reply = (body, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
let gists, drive, requests, next;

/** GitHub's gist API and Drive's file API, as far as storage.js uses them. */
globalThis.fetch = async (url, { method = "GET", body } = {}) => {
  const u = new URL(url);
  const id = decodeURIComponent(u.pathname.split("/").pop());
  requests.push(`${method} ${u.hostname}${u.pathname}`);
  if (u.hostname === "api.github.com") {
    const view = (g) => ({ ...g, files: Object.fromEntries(Object.entries(g.files).map(([n, content]) => [n, { filename: n, content }])) });
    const put = (g, files) => {
      for (const [n, f] of Object.entries(files)) {
        if (f) g.files[n] = f.content;
        else if (n in g.files) delete g.files[n];
        else return reply({ message: `no file ${n}` }, 422);
      }
      g.updated_at = new Date(1e12 + next++ * 1000).toISOString();
      return reply(view(g));
    };
    if (u.pathname === "/gists" && method === "GET") return reply(gists.map(view));
    if (method === "POST") {
      const b = JSON.parse(body);
      const g = { id: `g${next++}`, public: b.public, description: b.description, files: {} };
      gists.push(g);
      return put(g, b.files);
    }
    const g = gists.find((x) => x.id === id);
    if (!g) return reply({}, 404);
    if (method === "DELETE") return gists.splice(gists.indexOf(g), 1), new Response(null, { status: 204 });
    return method === "PATCH" ? put(g, JSON.parse(body).files) : reply(view(g));
  }
  const view = (f) => ({ id: f.id, name: f.name, parents: f.parents, modifiedTime: f.modifiedTime });
  const stamp = (f) => Object.assign(f, { modifiedTime: new Date(1e12 + next++ * 1000).toISOString() });
  if (method === "POST" && u.pathname.endsWith("/permissions")) return reply({});
  if (method === "POST") {
    const parts = body instanceof Blob ? (await body.text()).split(/--mz\w+(?:--)?/).map((p) => p.replace(/^\r\n[\s\S]*?\r\n\r\n/, "").replace(/\r\n$/, "")).filter(Boolean) : [body, ""];
    const f = stamp({ id: `file_${next++}`, ...JSON.parse(parts[0]), text: parts[1] });
    drive.push(f);
    return reply(view(f));
  }
  const q = u.searchParams.get("q");
  if (q) {
    const tag = q.match(/value='([^']+)'/)?.[1];
    const names = [...q.matchAll(/name = '([^']+)'/g)].map((m) => m[1]);
    const parent = q.match(/'([^']+)' in parents/)?.[1];
    return reply({ files: drive.filter((f) => (!tag || f.appProperties?.mzPortfolio === tag) && (!names.length || names.includes(f.name)) && (!parent || f.parents?.includes(parent))).map(view) });
  }
  const f = drive.find((x) => x.id === id);
  if (!f) return reply({}, 404);
  if (method === "DELETE") return drive.splice(drive.indexOf(f), 1), new Response(null, { status: 204 });
  if (method === "PATCH") return reply(view(stamp(Object.assign(f, { text: await new Response(body).text() }))));
  return u.searchParams.get("alt") === "media" ? reply(f.text) : reply(view(f));
};

const tabs = (...list) => ({ basics: { name: "A" }, meta: { "mz-portfolio-config": { tabs: list.map(([label, content]) => ({ label, type: "markdown", content })) } } });
beforeEach(() => {
  kept.clear();
  gists = [];
  drive = [];
  requests = [];
  next = 1;
});

for (const [name, signIn, publicFiles] of [
  ["GitHub", () => { localStorage.setItem("mz-gh-token", "t"); localStorage.setItem("mz-gh-user", JSON.stringify({ login: "octo" })); }, () => gists[0].files],
  ["Drive", () => { localStorage.setItem("mz-google-token", JSON.stringify({ token: "g", expiresAt: Date.now() + 3_600_000 })); localStorage.setItem("mz-google-user", JSON.stringify({ email: "a@b.c", provider: "google" })); }, () => Object.fromEntries(drive.filter((f) => f.text).map((f) => [f.name, f.text]))],
]) {
  test(`${name}: a tab's text is a file beside resume.json, and goes when the tab does`, async () => {
    signIn();
    const s = storage();
    await s.writeResume(null, JSON.stringify(tabs(["Notes", "# One"], ["Old", "bye"])), "resume.json");
    assert.deepEqual(Object.keys(publicFiles()).sort(), ["portfolio-tab-notes.txt", "portfolio-tab-old.txt", "resume.json"]);
    const { resume, source } = await s.findResume("resume.json");
    assert.deepEqual(resume.meta["mz-portfolio-config"].tabs.map((t) => t.content), ["# One", "bye"]);
    await s.writeResume(source, JSON.stringify(tabs(["Notes", "# Two"])), "resume.json");
    assert.deepEqual(Object.keys(publicFiles()).sort(), ["portfolio-tab-notes.txt", "resume.json"]);
    assert.equal(publicFiles()["portfolio-tab-notes.txt"], "# Two");
    assert.equal((await s.findResume("resume.json")).resume.meta["mz-portfolio-config"].tabs[0].content, "# Two");
  });

  test(`${name}: a file written by a newer version isn't opened for editing`, async () => {
    signIn();
    const { type, ...first } = await storage().writeResume(null, JSON.stringify(tabs()), "resume.json");
    const newer = JSON.stringify({ meta: { "mz-portfolio-config": { version: 99 } } });
    if (type === "gist") gists[0].files["resume.json"] = newer;
    else drive.find((f) => f.id === first.id).text = newer;
    await assert.rejects(storage().findResume("resume.json"), /newer version/);
  });
}

test("GitHub: private files share one secret gist, and publishing (which clears the draft) keeps the others", async () => {
  localStorage.setItem("mz-gh-token", "t");
  localStorage.setItem("mz-gh-user", JSON.stringify({ login: "octo" }));
  const s = storage();
  await s.saveDraft('{"savedAt":"2026-01-01"}');
  await s.writePrivate(ACCOUNT_FILE, '{"updatedAt":"2026-01-01"}');
  assert.equal(gists.length, 1);
  assert.equal(gists[0].public, false);
  await s.clearDraft();
  assert.deepEqual(Object.keys(gists[0].files), [ACCOUNT_FILE]);
  await s.deletePrivate(ACCOUNT_FILE);
  assert.equal(gists.length, 0);
});

test("GitHub: files under their old names are read, then replaced on the next save", async () => {
  localStorage.setItem("mz-gh-token", "t");
  localStorage.setItem("mz-gh-user", JSON.stringify({ login: "octo" }));
  gists.push({ id: "old", public: false, files: { [OLD_NAMES[DRAFT_FILE]]: '{"savedAt":"2026-01-02","n":1}' }, updated_at: "2026-01-02" });
  assert.equal(JSON.parse((await storage().loadDraft()).text).n, 1);
  await storage().saveDraft('{"savedAt":"2026-01-03","n":2}');
  assert.deepEqual(gists.flatMap((g) => Object.keys(g.files)), [DRAFT_FILE]);
  assert.equal(JSON.parse((await storage().loadDraft()).text).n, 2);
});

test("Drive: private files stay in the hidden app folder, old names replaced", async () => {
  localStorage.setItem("mz-google-token", JSON.stringify({ token: "g", expiresAt: Date.now() + 3_600_000 }));
  localStorage.setItem("mz-google-user", JSON.stringify({ email: "a@b.c", provider: "google" }));
  drive.push({ id: "old", name: OLD_NAMES[DRAFT_FILE], parents: ["appDataFolder"], text: '{"savedAt":"2026-01-02","n":1}' });
  assert.equal(JSON.parse((await storage().loadDraft()).text).n, 1);
  await storage().saveDraft('{"savedAt":"2026-01-03"}');
  assert.deepEqual(drive.map((f) => [f.name, f.parents[0]]), [[DRAFT_FILE, "appDataFolder"]]);
});

test("an uploaded image stays until a publish stops using it", async () => {
  const PNG = "data:image/png;base64,AAAA";
  const withImages = (...urls) => JSON.stringify({ projects: urls.map((image, i) => ({ name: `P${i}`, image })) });
  // Drive: the same name uploaded twice (projects are named by position, and can be reordered)
  localStorage.setItem("mz-google-token", JSON.stringify({ token: "g", expiresAt: Date.now() + 3_600_000 }));
  localStorage.setItem("mz-google-user", JSON.stringify({ email: "a@b.c", provider: "google" }));
  let source = await storage().writeResume(null, withImages(), "resume.json");
  const a = await storage().uploadImage(source, "portfolio-project-0-1", PNG);
  const b = await storage().uploadImage(source, "portfolio-project-0-1", PNG);
  const file = (url) => drive.find((f) => url.endsWith(f.id));
  assert.ok(file(a) && file(b));
  source = await storage().writeResume(source, withImages(a, b), "resume.json");
  requests = [];
  await storage().writeResume(source, withImages(b), "resume.json");
  assert.ok(requests.some((r) => r.startsWith("PATCH") && r.endsWith(file(a).id)), "the unused one is trashed");
  assert.ok(!requests.some((r) => r.endsWith(file(b).id)), "the used one isn't touched");

  // GitHub
  kept.clear();
  localStorage.setItem("mz-gh-token", "t");
  localStorage.setItem("mz-gh-user", JSON.stringify({ login: "octo" }));
  const link = (f) => `https://gist.githubusercontent.com/octo/x/raw/abc/${f}`;
  source = await storage().writeResume(null, withImages(link("portfolio-project-0-1.txt"), link("portfolio-project-1-1.txt")), "resume.json");
  Object.assign(gists[0].files, { "portfolio-project-0-1.txt": PNG, "portfolio-project-1-1.txt": PNG, "notes.txt": "theirs" });
  source = (await storage().findResume("resume.json")).source;
  await storage().writeResume(source, withImages(link("portfolio-project-1-1.txt")), "resume.json");
  assert.deepEqual(Object.keys(gists[0].files).sort(), ["notes.txt", "portfolio-project-1-1.txt", "resume.json"]);
});
