// The installed app and visits without a connection: sw.js saves complete
// versions only, opens from them, and never as something a browser refuses
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import vm from "node:vm";

const PUBLIC = new URL("../../public", import.meta.url).href;
const SRC = readFileSync(new URL(`${PUBLIC}/sw.js`), "utf8");
const ORIGIN = "https://site.test";

/** The bytes the site serves: text with \n, whatever git made of it here. */
function served(path) {
  const file = new URL(PUBLIC + (path === "/" ? "/index.html" : path.split("?")[0]));
  const data = readFileSync(file);
  return /\.(webp|png)$/.test(file.pathname) ? data : data.toString("utf8").replace(/\r\n/g, "\n");
}

/** Browser caches, shared by two versions of the worker. */
function cacheStorage() {
  const all = new Map();
  const pathOf = (r) => (typeof r === "string" ? r : r.url.replace(ORIGIN, ""));
  const cacheOf = (saved) => ({
    match: async (r, { ignoreSearch } = {}) => {
      const bare = (p) => (ignoreSearch ? p.split("?")[0] : p);
      return [...saved].find(([p]) => bare(p) === bare(pathOf(r)))?.[1].clone();
    },
    put: async (r, res) => {
      if (saved.has(pathOf(r))) throw Object.assign(new Error("Entry already exists."), { name: "InvalidAccessError" }); // as Chrome 159 does
      saved.set(pathOf(r), res);
    },
    delete: async (r) => saved.delete(pathOf(r)),
  });
  return {
    all,
    open: async (name) => cacheOf(all.get(name) || all.set(name, new Map()).get(name)),
    match: async (r) => { for (const saved of all.values()) { const hit = await cacheOf(saved).match(r); if (hit) return hit; } },
    keys: async () => [...all.keys()],
    delete: async (name) => all.delete(name),
  };
}

/** sw.js running with a network that can be cut or be behind, on a host that redirects .html like ours. */
function worker({ src = SRC, caches = cacheStorage() } = {}) {
  const on = {};
  const net = { up: true, asked: [], old: new Set() };
  const self = { addEventListener: (type, fn) => (on[type] = fn), skipWaiting() {}, clients: { claim() {} }, location: { origin: ORIGIN } };
  vm.runInNewContext(src, {
    self, caches, URL, Response, Promise, Error, Uint8Array, crypto: globalThis.crypto, setTimeout: (fn) => setTimeout(fn, 0),
    fetch: async (r) => {
      const path = typeof r === "string" ? r : r.url.replace(ORIGIN, "");
      net.asked.push(path);
      if (!net.up) throw new TypeError("Failed to fetch");
      const res = new Response(net.answer?.(path) ?? (net.old.has(path) ? "from the version before" : served(path)));
      if (/\.html$/.test(path)) Object.defineProperty(res, "redirected", { value: true });
      return res;
    },
  });
  const run = async (type, event = {}) => {
    const later = [];
    let answer;
    on[type]({ ...event, waitUntil: (p) => later.push(p), respondWith: (p) => (answer = p) });
    const res = await answer;
    await Promise.all(later);
    return res;
  };
  const get = (path, more) => run("fetch", { request: { method: "GET", mode: "cors", destination: "script", url: ORIGIN + path, ...more } });
  const open = (path, destination = "document") => get(path, { mode: "navigate", destination });
  const saved = () => [...caches.all.values()].at(-1);
  return { run, get, open, net, saved, caches };
}

test("offline after one visit: any address opens, and never as a saved redirect", async () => {
  const w = worker();
  await w.run("install");
  w.net.up = false;
  for (const path of ["/", "/someone/blog", "/edit", "/resume/edit", "/edit/post"]) {
    const res = await w.open(path);
    assert.match(await res.text(), /<div id="app"|id="app"/, path);
    assert.ok(!res.redirected, `${path}: a browser refuses a saved redirect as a page`);
  }
  assert.ok(!(await w.open("/markup/sandbox.html", "iframe")).redirected);
});

test("saved files are used without asking the network", async () => {
  const w = worker();
  await w.run("install");
  w.net.asked = [];
  assert.equal(await (await w.get("/scripts/app.js")).text(), served("/scripts/app.js"));
  assert.deepEqual(w.net.asked, []);
});

test("a file from another version is never saved, whether it's needed at once or later", async () => {
  const w = worker();
  w.net.old.add("/scripts/app.js");
  await assert.rejects(w.run("install"), /app\.js isn't the version/);
  assert.ok(!w.saved().has("/scripts/app.js"));

  const later = worker();
  await later.run("install");
  later.net.old.add("/scripts/views/docs.js");
  await later.get("/scripts/views/docs.js");
  assert.ok(!later.saved().has("/scripts/views/docs.js"));
});

test("an update gets only what changed, and keeps the editor of someone who had it", async () => {
  const first = worker();
  await first.run("install");
  await first.run("message", { data: { type: "mz-keep-app" } });
  assert.ok(first.saved().has("/scripts/edit/mode.js"));

  const version = SRC.match(/VERSION = "(\w+)"/)[1];
  const next = worker({ src: SRC.replace(version, "0123456789ab"), caches: first.caches });
  // the page says the new version too
  await next.run("install").catch((e) => assert.match(e.message, /index\.html/));
  assert.deepEqual([...new Set(next.net.asked)], ["/index.html"]);
});

test("the editor is kept only when the app asks for it", async () => {
  const w = worker();
  await w.run("install");
  assert.ok(!w.saved().has("/scripts/edit/mode.js"));
  await w.run("message", { data: { type: "mz-keep-app" } });
  for (const f of ["/scripts/edit/mode.js", "/scripts/resume/index.js", "/scripts/views/docs.js"]) assert.ok(w.saved().has(f), f);
  w.net.asked = [];
  await w.run("message", { data: { type: "mz-keep-app" } });
  assert.deepEqual(w.net.asked, []);
});

test("pages that aren't the app come from the network, not as the app", async () => {
  const w = worker();
  await w.run("install");
  for (const file of readdirSync(new URL(PUBLIC)).filter((f) => f.endsWith(".html") && f !== "index.html")) {
    const path = `/${file.replace(/\.html$/, "")}`; // where the host sends /privacy.html
    assert.ok(SRC.match(/OTHER_PAGES = \[(.*)\]/)[1].includes(`"${path}"`), `add ${path} to OTHER_PAGES in sw.js`);
  }
  assert.ok(existsSync(new URL(`${PUBLIC}/privacy.html`)));
});

test("an install that was interrupted is finished by the next one", async () => {
  const w = worker();
  const late = "/scripts/app.js";
  w.net.old.add(late);
  await assert.rejects(w.run("install"));
  w.net.old.clear();
  w.net.asked.length = 0;
  await w.run("install");
  assert.ok(w.saved().has(late));
  assert.ok(w.net.asked.length < 5, "what was already saved isn't asked again");
});

test("raw GitHub files: the saved copy first, refreshed behind it; never one that must be current", async () => {
  const w = worker();
  const raw = "https://gist.githubusercontent.com/someone/1/raw/a.txt";
  const net = { text: "one" };
  const get = (more) => w.run("fetch", { request: { method: "GET", mode: "cors", destination: "", url: raw, ...more } });
  w.net.answer = () => net.text;
  assert.equal(await (await get()).text(), "one");
  await new Promise((r) => setTimeout(r, 5));
  net.text = "two";
  assert.equal(await (await get()).text(), "one");
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(await (await get()).text(), "two");
  assert.equal(await get({ cache: "no-store" }), undefined, "left to the browser");
});
