import { test } from "node:test";
import assert from "node:assert/strict";
import { postDrafts, POST_DRAFTS_KEY, OLD_POST_DRAFT_KEY } from "../../public/scripts/edit/post-drafts.js";

function memory(full = false) {
  const m = new Map();
  return { m, get: (k) => structuredClone(m.get(k) ?? null), set: (k, v) => !full && Boolean(m.set(k, v)), remove: (k) => m.delete(k) };
}

test("post drafts: each post keeps its own, and a new post its own", () => {
  const d = postDrafts(memory());
  d.set("a", { body: "A" });
  d.set("b", { body: "B" });
  d.set(null, { body: "new" });
  assert.equal(d.get("a").body, "A");
  assert.equal(d.get("b").body, "B");
  assert.equal(d.get(null).body, "new");
  d.remove("a");
  assert.equal(d.get("a"), null);
  assert.equal(d.get("b").body, "B");
});

test("post drafts: a draft kept by an older version is still there, and moves on the next save", () => {
  const s = memory();
  s.m.set(OLD_POST_DRAFT_KEY, { gistId: "a", body: "old" });
  const d = postDrafts(s);
  assert.equal(d.get("a").body, "old");
  assert.equal(d.get("b"), null);
  d.set("b", { gistId: "b", body: "B" });
  assert.equal(d.get("a").body, "old");
  assert.equal(s.m.has(OLD_POST_DRAFT_KEY), false);
  d.remove("a");
  d.remove("b");
  assert.equal(s.m.has(POST_DRAFTS_KEY), false);
});

test("post drafts: when the browser can't keep it, it says so and the older draft stays", () => {
  const s = memory(true);
  s.m.set(OLD_POST_DRAFT_KEY, { gistId: "a", body: "old" });
  assert.equal(postDrafts(s).set("b", {}), false);
  assert.equal(postDrafts(s).get("a").body, "old");
});
