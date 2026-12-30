// The offline copy: what sw.js saves can really be shown without a connection
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const SRC = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");

/** sw.js running with a network that can be cut, on a host that redirects .html like ours. */
function worker() {
  const on = {};
  const saved = new Map();
  const net = { up: true, asked: [] };
  const pathOf = (r) => (typeof r === "string" ? r : r.url.replace("https://site.test", ""));
  const cache = {
    match: async (r, { ignoreSearch } = {}) => {
      const bare = (p) => (ignoreSearch ? p.split("?")[0] : p);
      return [...saved].find(([p]) => bare(p) === bare(pathOf(r)))?.[1].clone();
    },
    put: async (r, res) => void saved.set(pathOf(r), res),
  };
  const self = { addEventListener: (type, fn) => (on[type] = fn), skipWaiting() {}, clients: { claim() {} }, location: { origin: "https://site.test" } };
  vm.runInNewContext(SRC, {
    self, URL, Response, Promise, Error,
    caches: { open: async () => cache, match: cache.match, keys: async () => [] },
    fetch: async (r) => {
      if (!net.up) throw new TypeError("Failed to fetch");
      net.asked.push(pathOf(r));
      const res = new Response(`file ${pathOf(r)}`);
      if (/\.html$/.test(pathOf(r))) Object.defineProperty(res, "redirected", { value: true });
      return res;
    },
  });
  const run = async (type, event = {}) => {
    let wait;
    on[type]({ ...event, waitUntil: (p) => (wait = p), respondWith: (p) => (wait = p) });
    return wait;
  };
  const open = (path, destination = "document") => run("fetch", { request: { method: "GET", mode: "navigate", destination, url: `https://site.test${path}` } });
  return { run, open, net, saved };
}

test("offline after one visit: any address opens, and never as a saved redirect", async () => {
  const w = worker();
  await w.run("install");
  w.net.up = false;
  for (const path of ["/", "/someone/blog", "/edit", "/resume/edit", "/edit/post"]) {
    const res = await w.open(path);
    assert.equal(await res.text(), "file /index.html", path);
    assert.ok(!res.redirected, `${path}: a browser refuses a saved redirect as a page`);
  }
  assert.ok(!(await w.open("/markup/sandbox.html", "iframe")).redirected);
});

test("offline: the editor is kept only when the app asks for it, and only what's missing is fetched", async () => {
  const w = worker();
  await w.run("install");
  assert.ok(!w.saved.has("/scripts/edit/mode.js"));
  await w.run("message", { data: { type: "mz-keep-app" } });
  for (const f of ["/scripts/edit/mode.js", "/scripts/resume/index.js", "/scripts/views/docs.js"]) assert.ok(w.saved.has(f), f);
  w.net.asked = [];
  await w.run("message", { data: { type: "mz-keep-app" } });
  assert.deepEqual(w.net.asked, []);
});
