// Which route answers a request (private/app.js): node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import app from "../app.js";

const env = { ASSETS: { fetch: async (r) => new Response(`file ${new URL(r.url).pathname}`, { headers: { "Content-Type": "text/plain" } }) } };
const ask = (path, init) => app.fetch(new Request(`https://site.test${path}`, init), env, { waitUntil() {} });

test("app: sign-in and embed paths reach their routes, with or without a final slash", async () => {
  assert.equal((await ask("/api/auth/login")).headers.get("Location"), "https://site.test/edit#gh_error=not_configured");
  assert.equal((await ask("/api/auth/login/")).status, 302);
  assert.equal((await ask("/api/auth/callback?error=access_denied")).headers.get("Location"), "https://site.test/edit#gh_error=denied");
  assert.equal((await ask("/api/embed?url=x", { headers: { "Sec-Fetch-Site": "cross-site" } })).status, 403);
});

test("app: everything else, and any other method, gets the file", async () => {
  for (const path of ["/", "/someone/blog", "/api/nope", "/constructor", "//evil.example"]) assert.match(await (await ask(path)).text(), /^file /);
  assert.equal(await (await ask("/api/auth/login", { method: "POST" })).text(), "file /api/auth/login");
});
