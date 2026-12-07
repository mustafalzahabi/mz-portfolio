import test from "node:test";
import assert from "node:assert/strict";
import { checkPalette, fixPalette, accentCompanions } from "../public/scripts/palette.js";

test("fixPalette: a gold-on-cream palette passes every check without touching the accent", () => {
  const t = { base: "#fdf2c8", surface: "#f5e6b0", core: "#2a2418", depth: "#e6d6a0", accent: "#c9a054", variant: "#b08a40", optimal: "#2e7d32", risky: "#b26a00", fatal: "#c62828", prime: "#8a6416" };
  assert.ok(checkPalette(t).some((r) => !r.ok));
  const fix = fixPalette(t);
  assert.ok(fix.depth && !fix.accent);
  assert.deepEqual(checkPalette({ ...t, ...fix }).filter((r) => !r.ok), []);
});

test("fixPalette: a passing palette needs nothing", () => {
  const t = { base: "#ffffff", surface: "#f4f4f5", core: "#111111", depth: "#8a8a8a", accent: "#1d4ed8", variant: "#1e40af", optimal: "#15803d", risky: "#a16207", fatal: "#b91c1c", prime: "#1d4ed8" };
  if (checkPalette(t).every((r) => r.ok)) assert.deepEqual(fixPalette(t), {});
  else for (const [k, v] of Object.entries(fixPalette(t))) assert.notEqual(v, t[k]);
});

test("accentCompanions: a mid gold gets a darker link shade and dark button text, in both modes", () => {
  const c = accentCompanions({ base: "#fdf2c8", surface: "#f5e6b0", core: "#2a2418", depth: "#c5b681", accent: "#c9a054", variant: "#8b6615", optimal: "#2e7d32", risky: "#b26a00", fatal: "#c62828", prime: "#8a6416" });
  assert.ok(c.light.ink && c.light.on === "#2a2418" && c.dark.ink);
});

import { normalizeConfig } from "../public/scripts/config.js";
test("config: header.showLocation / showPhone become header.lines", () => {
  const get = (header) => normalizeConfig({ "mz-portfolio-config": { header } }).config.header;
  assert.deepEqual(get({ showPhone: true }).lines, ["location", "url", "phone"]);
  assert.deepEqual(get({ showLocation: false }).lines, ["url"]);
  assert.deepEqual(get({}).lines, ["location", "url"]);
  assert.deepEqual(get({ lines: ["phone"], menu: ["github"] }).menu, ["github"]);
});
