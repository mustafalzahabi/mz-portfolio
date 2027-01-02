// Contact details "on request" (contact.js): never in the public file, never lost
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

const kept = new Map();
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k), key: (i) => [...kept.keys()][i], get length() { return kept.size; } };
globalThis.location ??= { hostname: "localhost", pathname: "/", search: "", origin: "http://localhost", href: "http://localhost/", hash: "" };
const { storage } = await import("../../public/scripts/storage.js");
const { CONTACT_FILE, DRAFT_FILE } = await import("../../public/scripts/files.js");
const { splitContact, joinContact, onRequestOf, contactChosen, askLink, askEmail, passEmail, contactList } = await import("../../public/scripts/contact.js");
const { normalizeConfig } = await import("../../public/scripts/config.js");
const { buildViewModel } = await import("../../public/scripts/merge.js");
const { prune } = await import("../../public/scripts/editor-core.js");
const theme = (await import("../../public/scripts/resume/themes/portfolio.js")).default;

const PHONE = "+1 555 0100";
const STREET = "1 Test Street";
const FOLDER = "folder_1234567890";
const resume = (onRequest, extra = {}) => ({
  basics: { name: "Full Name", email: "me@example.com", phone: PHONE, location: { address: STREET, postalCode: "12345", city: "City" }, ...extra },
  ...(onRequest ? { meta: { "mz-portfolio-config": { contact: { onRequest } } } } : {}),
});

let gists, drive, next, fail, order;
const reply = (body, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
const when = () => new Date(1e12 + next++ * 1000).toISOString();
globalThis.fetch = async (url, { method = "GET", body } = {}) => {
  const u = new URL(url);
  const id = decodeURIComponent(u.pathname.split("/").pop());
  if (u.hostname === "gist.githubusercontent.com") {
    const [, , gid, , , name] = u.pathname.split("/");
    const text = gists.find((g) => g.id === gid)?.files[name];
    return text === undefined ? reply("", 404) : reply(text);
  }
  if (u.hostname === "api.github.com") {
    const view = (g) => ({ ...g, files: Object.fromEntries(Object.entries(g.files).map(([n, content]) => [n, { filename: n, content, raw_url: `https://gist.githubusercontent.com/octo/${g.id}/raw/abc123/${n}` }])) });
    const put = (g, files) => {
      order.push(`${g.public ? "public" : "private"}: ${Object.keys(files).join()}`);
      for (const [n, f] of Object.entries(files)) f ? (g.files[n] = f.content) : delete g.files[n];
      g.updated_at = when();
      return reply(view(g));
    };
    if (u.pathname === "/gists" && method === "GET") return reply(gists.map(view));
    if (method === "POST") {
      const b = JSON.parse(body);
      if (fail === "private" && !b.public) return reply({ message: "down" }, 500);
      const g = { id: `aa${next++}`, public: b.public, description: b.description, files: {} };
      gists.push(g);
      return put(g, b.files);
    }
    const g = gists.find((x) => x.id === id);
    if (!g) return reply({}, 404);
    if (fail === "private" && !g.public) return reply({ message: "down" }, 500);
    if (method === "DELETE") return gists.splice(gists.indexOf(g), 1), new Response(null, { status: 204 });
    return method === "PATCH" ? put(g, JSON.parse(body).files) : reply(view(g));
  }
  const view = (f) => ({ id: f.id, name: f.name, parents: f.parents, modifiedTime: f.modifiedTime, mimeType: f.mimeType });
  if (method === "POST" && u.pathname.endsWith("/permissions")) return reply({});
  if (method === "POST") {
    const parts = body instanceof Blob ? (await body.text()).split(/--mz\w+(?:--)?/).map((p) => p.replace(/^\r\n[\s\S]*?\r\n\r\n/, "").replace(/\r\n$/, "")).filter(Boolean) : [body, ""];
    const f = { id: `file_${next++}`, ...JSON.parse(parts[0]), text: parts[1], modifiedTime: when() };
    drive.push(f);
    return reply(view(f));
  }
  const q = u.searchParams.get("q");
  if (q) {
    const tag = q.match(/value='([^']+)'/)?.[1];
    const names = [...q.matchAll(/name = '([^']+)'/g)].map((m) => m[1]);
    assert.ok(!names.includes("undefined"));
    return reply({ files: drive.filter((f) => (!tag || f.appProperties?.mzPortfolio === tag) && (!names.length || names.includes(f.name))).map(view) });
  }
  const f = drive.find((x) => x.id === id);
  if (!f) return reply({}, 404);
  if (method === "DELETE") return drive.splice(drive.indexOf(f), 1), new Response(null, { status: 204 });
  if (method === "PATCH") return reply(view(Object.assign(f, { text: await new Response(body).text(), modifiedTime: when() })));
  return u.searchParams.get("alt") === "media" ? reply(f.text) : reply(view(f));
};

const github = () => { localStorage.setItem("mz-gh-token", "t"); localStorage.setItem("mz-gh-user", JSON.stringify({ login: "octo" })); };
const google = () => { localStorage.setItem("mz-google-token", JSON.stringify({ token: "g", expiresAt: Date.now() + 3_600_000 })); localStorage.setItem("mz-google-user", JSON.stringify({ email: "a@b.c", provider: "google" })); };
const everyPublicText = () => JSON.stringify([gists.filter((g) => g.public), drive.filter((f) => f.parents?.[0] !== "appDataFolder")]);
const save = (source, r) => storage().writeResume(source, JSON.stringify(r), "resume.json");
const open = () => storage().findResume("resume.json");
beforeEach(() => {
  kept.clear();
  [gists, drive, next, fail, order] = [[], [], 1, null, []];
});

test("split and joined again, a resume is what it was; nothing marked, nothing touched", () => {
  const full = resume(["phone", "address"]);
  const { resume: open, values } = splitContact(full);
  assert.ok(!JSON.stringify(open).includes(PHONE) && !JSON.stringify(open).includes(STREET));
  assert.equal(open.basics.location.city, "City");
  assert.equal(open.basics.email, "me@example.com");
  assert.deepEqual(joinContact(open, values), full);
  assert.equal(splitContact(resume()).resume.basics.phone, PHONE);
  assert.deepEqual(onRequestOf(resume(["phone", "nonsense"])), ["phone"]);
  assert.equal(contactList(["email", "phone", "address"]), "email address, phone number and street address");
});

test("\"everyone\" is an answer too: it's kept, and not asked again", () => {
  assert.equal(contactChosen(resume()), false);
  assert.equal(contactChosen(prune(resume([]))), true);
});

for (const [name, signIn] of [["GitHub", github], ["Drive", google]]) {
  test(`${name}: a detail on request is only in the private file, and back when its owner opens the editor`, async () => {
    signIn();
    let source = await save(null, resume());
    assert.ok(everyPublicText().includes(PHONE));
    source = await save(source, resume(["phone", "address"]));
    assert.ok(!everyPublicText().includes(PHONE) && !everyPublicText().includes(STREET));
    assert.ok(everyPublicText().includes("onRequest"));
    assert.deepEqual((await open()).resume.basics, resume().basics);
    assert.equal(JSON.parse(await (await storage().readResume(source)).read()).basics.phone, PHONE);

    // public again: the private copy goes, a draft beside it stays
    await storage().saveDraft("{}");
    await save(source, resume([]));
    assert.ok(everyPublicText().includes(PHONE));
    const names = [...gists.filter((g) => !g.public).flatMap((g) => Object.keys(g.files)), ...drive.filter((f) => f.parents?.[0] === "appDataFolder").map((f) => f.name)];
    assert.deepEqual(names, [DRAFT_FILE]);
  });
}

test("the private file is saved before the public one loses the detail, and if it can't be, nothing changes", async () => {
  github();
  const source = await save(null, resume());
  order = [];
  await save(source, resume(["phone"]));
  assert.match(order[0], /^private: portfolio-private-contact/);
  assert.match(order[1], /^public/);
  await save(source, resume([]));
  gists.splice(1);
  fail = "private";
  await assert.rejects(save(source, resume(["phone"])));
  assert.ok(everyPublicText().includes(PHONE));
});

test("private details that can't be read stop the editor", async () => {
  github();
  await save(null, resume(["phone"]));
  fail = "private";
  await assert.rejects(open(), /private contact details couldn't be read from GitHub/);
});

test("a detail the editor never had stays in the private file", async () => {
  github();
  const source = await save(null, resume(["phone"]));
  const without = resume(["phone"]);
  delete without.basics.phone;
  await save(source, without);
  assert.equal((await open()).resume.basics.phone, PHONE);
});

test("linked: both accounts keep it, and either one gives it back", async () => {
  github();
  google();
  localStorage.setItem("mz-account", JSON.stringify({ v: 1, github: { login: "octo" }, google: { email: "a@b.c", folderId: FOLDER }, prefs: { publishTo: "both" }, updatedAt: "2026-01-01" }));
  gists.push({ id: "aa0", public: true, files: { "resume.json": JSON.stringify(resume()) }, updated_at: when() });
  drive.push({ id: "file_0", name: "resume.json", parents: [FOLDER], appProperties: { mzPortfolio: "resume" }, text: JSON.stringify(resume()), modifiedTime: when() });
  const { source } = await open();
  const saved = await save(source, resume(["phone"]));
  assert.ok(!everyPublicText().includes(PHONE));
  assert.deepEqual(storage().copiesWith(saved, ["phone"]), []);
  drive = drive.filter((f) => f.name !== CONTACT_FILE);
  assert.equal((await open()).resume.basics.phone, PHONE);
});

test("linked: says when a copy it doesn't publish to still has the detail", async () => {
  github();
  google();
  localStorage.setItem("mz-account", JSON.stringify({ v: 1, github: { login: "octo" }, google: { email: "a@b.c", folderId: FOLDER }, prefs: { publishTo: "github" }, updatedAt: "2026-01-01" }));
  gists.push({ id: "aa0", public: true, files: { "resume.json": JSON.stringify(resume()) }, updated_at: when() });
  drive.push({ id: "file_0", name: "resume.json", parents: [FOLDER], appProperties: { mzPortfolio: "resume" }, text: JSON.stringify(resume()), modifiedTime: when() });
  const saved = await save((await open()).source, resume(["phone"]));
  assert.deepEqual(storage().copiesWith(saved, ["phone"]), ["Google Drive"]);
});

test("replacing the gist: every file moves, links follow, the old one goes", async () => {
  github();
  const image = (id) => `https://gist.githubusercontent.com/octo/${id}/raw/abc123/portfolio-photo.txt`;
  let source = await save(null, resume());
  const old = source.id;
  gists[0].files["portfolio-photo.txt"] = "data:image/png;base64,AAAA";
  gists[0].files["notes.txt"] = "theirs";
  const full = resume(["phone"]);
  full.meta["mz-portfolio-config"].profile = { photo: image(old) };
  // still public: refused, nothing deleted
  gists[0].files["resume.json"] = JSON.stringify(full);
  await assert.rejects(storage().replaceGist(source, "{}"), /Publish first/);
  gists[0].files["resume.json"] = JSON.stringify(resume());

  source = (await open()).source;
  source = await save(source, full);
  const made = await storage().replaceGist(source, JSON.stringify(full));
  const [gist, ...others] = gists.filter((g) => g.public);
  assert.equal(others.length, 0);
  assert.notEqual(gist.id, old);
  assert.equal(made.source.id, gist.id);
  assert.deepEqual(Object.keys(gist.files).sort(), ["notes.txt", "portfolio-photo.txt", "resume.json"]);
  assert.ok(!JSON.stringify(gist).includes(old) && gist.files["resume.json"].includes(image(gist.id)));
  assert.ok(!made.relink(JSON.stringify(full)).includes(old));
  assert.equal((await open()).resume.basics.phone, PHONE);
  await save(made.source, full); // goes on with the new gist
});

test("visitors: what's on request is said, never filled in from GitHub, and can be asked for", () => {
  const { resume: open } = splitContact(resume(["email", "phone"], { profiles: [{ network: "LinkedIn", url: "https://www.linkedin.com/in/x" }] }));
  const { config, warnings } = normalizeConfig(open.meta);
  assert.deepEqual(warnings, []);
  const b = buildViewModel({ resume: open, github: { login: "x", email: "github@example.com" }, repos: [], posts: [], source: {} }, config).basics;
  assert.equal(b.email, "");
  assert.deepEqual(b.onRequest, ["email", "phone"]);
  assert.deepEqual(askLink(b, "phone"), { href: "https://www.linkedin.com/in/x", by: "LinkedIn" });
  assert.equal(askLink({ profiles: [] }, "phone"), null);
  assert.match(askLink({ name: "A", email: "a@b.c" }, "phone").href, /^mailto:a@b\.c\?subject=Your%20phone%20number&body=Hello%20A/);
  const html = theme.render(open);
  assert.ok(html.includes("Phone on request") && !html.includes(PHONE));
  assert.ok(theme.render(resume(["phone"])).includes(PHONE), "the owner's own print has it");
});

test("the link in the PDF: the same while nothing changes, and an old PDF never shows a new number", async () => {
  github();
  await save(null, resume(["phone", "address"]));
  const { resumePass, renewResumePass, refreshPasses } = await import("../../public/scripts/contact-access.js");
  const { openPass } = await import("../../public/scripts/passes.js");
  const fileOf = (pass) => gists.flatMap((g) => Object.entries(g.files)).find(([n]) => n === `portfolio-pass-${pass.id}.txt`)?.[1];
  const values = (phone) => ({ phone: { phone } });
  assert.equal(await resumePass(), null);

  const first = await renewResumePass(values(PHONE), null);
  assert.deepEqual((await openPass(first.key, fileOf(first))).values, values(PHONE), "no street address");
  assert.ok(!everyPublicText().includes(PHONE));
  const days = (Date.parse(first.until) - Date.now()) / 864e5;
  assert.ok(days > 89 && days <= 90);
  assert.equal((await renewResumePass(values(PHONE), await resumePass())).id, first.id);

  // a PDF made later: the same link, its days start again
  const later = await renewResumePass(values(PHONE), { ...first, until: new Date(Date.now() + 5 * 864e5).toISOString() });
  assert.equal(later.key, first.key);
  assert.ok(Date.parse(later.until) >= Date.parse(first.until));
  assert.ok(later.id === first.id && (await resumePass()).id === first.id);

  const changed = resume(["phone", "address"]);
  changed.basics.phone = "+1 555 0199";
  await refreshPasses(changed);
  const second = await resumePass();
  assert.notEqual(second.id, first.id);
  assert.equal(fileOf(first), undefined);
  assert.deepEqual((await openPass(second.key, fileOf(second))).values, values("+1 555 0199"));

  delete changed.basics.phone;
  await refreshPasses(changed);
  assert.equal(await resumePass(), null);
  assert.equal(fileOf(second), undefined);
});

test("asking and answering by email: nothing to fill in, and the link goes to the person", () => {
  const ask = askEmail({ name: "A", email: "a@b.c" }, { want: ["phone"] }, "https://x.example/a", "https://x.example/?requests#ask=1");
  assert.ok(ask.to === "a@b.c" && ask.body.includes("#ask=1") && !/:\s*\n\s*Company/.test(ask.body));
  const answer = passEmail({ name: "hr@c.example", email: "hr@c.example", want: ["phone"] }, "https://x.example/a#see=1", "A", "1 May 2027");
  assert.ok(answer.to === "hr@c.example" && answer.body.startsWith("Hello,\n") && answer.body.includes("#see=1") && answer.body.includes("1 May 2027"));
});
