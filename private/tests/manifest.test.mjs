// The installed app: its icons exist at the size they claim, and its shortcuts open an editor
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { parsePath } from "../../public/scripts/router.js";

const file = (path) => readFileSync(new URL(`../../public${path}`, import.meta.url));
const manifest = JSON.parse(file("/manifest.json"));

/** A PNG's "192x192", from its header. */
const sizeOf = (png) => {
  assert.equal(png.toString("latin1", 1, 4), "PNG");
  return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
};

test("manifest: every icon is a real PNG of the size it says", () => {
  for (const icon of [...manifest.icons, ...manifest.shortcuts.flatMap((s) => s.icons)]) {
    assert.equal(sizeOf(file(icon.src)), icon.sizes, icon.src);
  }
});

test("manifest: both sizes come in a rounded and an edge-to-edge version", () => {
  const have = manifest.icons.map((i) => `${i.purpose} ${i.sizes}`).sort();
  assert.deepEqual(have, ["any 192x192", "any 512x512", "maskable 192x192", "maskable 512x512"]);
});

test("manifest: shortcuts work for anyone, signed in or not", () => {
  assert.deepEqual(manifest.shortcuts.map((s) => [s.name, parsePath(s.url, "/").target || ""]), [["Edit portfolio", ""], ["Edit resume", "resume"], ["New post", "post"]]);
  for (const s of manifest.shortcuts) assert.equal(parsePath(s.url, "/").view, "edit", s.url);
});
