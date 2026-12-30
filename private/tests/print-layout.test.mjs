// The resume's print layout as config keeps it: paper, margins, scale, numbers and each block's choices.
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeConfig, cleanPrintFlags } from "../../public/scripts/config.js";
import { printMedia } from "../../public/scripts/edit/print-layout.js";

const layoutOf = (layout) => normalizeConfig({ "mz-portfolio-config": { resume: { layout } } });

test("an empty layout gets the defaults: Letter, portrait, 0.5 in margins, 100%", () => {
  const { config, warnings } = layoutOf(undefined);
  assert.deepEqual(warnings, []);
  assert.deepEqual(config.resume.layout, {
    paper: "letter", orient: "portrait", margins: { top: 0.5, right: 0.5, bottom: 0.5, left: 0.5 },
    scale: 100, numbers: "none", header: false, blocks: {},
  });
});

test("values out of range are clamped and unknown ones fall back, with a warning", () => {
  const { config, warnings } = layoutOf({ paper: "tabloid", scale: 20, margins: { top: 9 }, numbers: "roman" });
  assert.equal(config.resume.layout.paper, "letter");
  assert.equal(config.resume.layout.scale, 50);
  assert.equal(config.resume.layout.margins.top, 3);
  assert.equal(config.resume.layout.numbers, "none");
  assert.ok(warnings.length >= 4);
});

test("blocks keep only known flags and keys, per theme", () => {
  const { config } = layoutOf({ blocks: { portfolio: { abc: { b: 1, z: 1 }, "x1.2": { k: true, x: 1 }, "BAD KEY": { b: 1 }, empty: {} }, other: "nope" } });
  assert.deepEqual(config.resume.layout.blocks, { portfolio: { abc: { b: 1 }, "x1.2": { k: 1, x: 1 } } });
});

test("cleanPrintFlags ignores anything that isn't an object of flags", () => {
  assert.deepEqual(cleanPrintFlags(null), {});
  assert.deepEqual(cleanPrintFlags([1, 2]), {});
  assert.deepEqual(cleanPrintFlags({ a: null, b: "x", c: { b: 0, k: 1 } }), { c: { k: 1 } });
});

test("at most 400 blocks per theme are kept", () => {
  const many = Object.fromEntries(Array.from({ length: 450 }, (_, i) => [`k${i}`, { b: 1 }]));
  assert.equal(Object.keys(cleanPrintFlags(many)).length, 400);
});

test("printMedia: print rules apply, screen-only ones don't, and widths are the paper's", () => {
  assert.equal(printMedia("print"), "all");
  assert.equal(printMedia("only print and (color)"), "all and (color)");
  assert.equal(printMedia("screen and (max-width: 600px)"), "not all");
  assert.equal(printMedia("(max-width: 640px)", 816), "not all");
  assert.equal(printMedia("(max-width: 640px)", 559), "all");
  assert.equal(printMedia("(min-width: 48em)", 816), "all");
  assert.equal(printMedia("(width >= 48em)", 559), "not all");
  assert.equal(printMedia("print, (min-width: 9999px)", 816), "all, not all");
  assert.equal(printMedia("(prefers-color-scheme: dark) and (min-width: 400px)", 816), "(prefers-color-scheme: dark)");
});
