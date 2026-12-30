// resume.json belongs to the JSON Resume standard (jsonresume.org), not to us.
// If one of these fails, the fix is almost never to change the test: read
// AGENTS.md (Data rules) first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { pack, unpack, exportFile, CONFIG_KEY, CONFIG_VERSION } from "../../public/scripts/resume-file.js";
import { TAB_FILE } from "../../public/scripts/files.js";
import { normalizeConfig } from "../../public/scripts/config.js";
import { prune } from "../../public/scripts/editor-core.js";

const read = (f) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8"));
// github.com/jsonresume/resume-schema, schema.json (a copy, so tests need no network)
const SCHEMA = read("json-resume-schema.json");
const NOW = "2026-05-01T10:20:30.456Z";

/** What of JSON Schema that file uses: type, properties, items, pattern, $ref. */
function problems(schema, value, at = "resume") {
  if (schema.$ref) return problems(SCHEMA.definitions[schema.$ref.split("/").pop()], value, at);
  const type = Array.isArray(value) ? "array" : value === null ? "null" : typeof value;
  if (schema.type && schema.type !== type) return [`${at}: ${type}, should be ${schema.type}`];
  const out = [];
  if (schema.pattern && !new RegExp(schema.pattern).test(value)) out.push(`${at}: "${value}" doesn't match`);
  for (const [k, s] of Object.entries(schema.properties || {})) if (type === "object" && k in value) out.push(...problems(s, value[k], `${at}.${k}`));
  if (type === "array" && schema.items) value.forEach((v, i) => out.push(...problems(schema.items, v, `${at}[${i}]`)));
  return out;
}
/** Fields the standard doesn't know, anywhere outside our own block. */
function extras(schema, value, at = "resume") {
  if (Array.isArray(value)) return value.flatMap((v, i) => extras(schema?.items, v, `${at}[${i}]`));
  if (!value || typeof value !== "object" || !schema?.properties) return [];
  return Object.entries(value).flatMap(([k, v]) => (k === CONFIG_KEY ? [] : k in schema.properties ? extras(schema.properties[k], v, `${at}.${k}`) : [`${at}.${k}`]));
}

const inApp = () => ({
  basics: { name: "Ada", label: "Engineer", email: "a@b.co" },
  projects: [
    { name: "One", url: "https://e.com", image: "https://e.com/1.png", images: ["https://e.com/2.png"] },
    { name: "One", image: "https://e.com/other.png" },
    { name: "Plain" },
  ],
  meta: { [CONFIG_KEY]: { projects: { layout: "list" }, tabs: [
    { label: "About me", type: "markdown", content: "# Hi" },
    { label: "About me", type: "html", content: "<b>x</b>", height: 400 },
    { label: "Fresh", type: "markdown", content: "" },
    { label: "Site", type: "link", url: "https://e.com" },
  ] } },
});

test("what's published is a valid JSON Resume, with nothing of ours outside our block", () => {
  const { resume } = pack(inApp(), { now: NOW });
  assert.deepEqual(problems(SCHEMA, resume), []);
  assert.deepEqual(extras(SCHEMA, resume), []);
  assert.deepEqual(extras(SCHEMA, exportFile(inApp())), []);
  assert.equal(Object.keys(resume)[0], "$schema");
  assert.equal(resume.meta.lastModified, "2026-05-01T10:20:30Z");
  assert.equal(resume.meta.version, undefined, "meta.version is the standard's, not ours");
  assert.equal(resume.meta[CONFIG_KEY].version, CONFIG_VERSION);
});

test("saved and opened again, a portfolio is what it was", () => {
  const { resume, files } = pack(inApp(), { now: NOW });
  assert.deepEqual(files, { "portfolio-tab-about-me.txt": "# Hi", "portfolio-tab-about-me-2.txt": "<b>x</b>" });
  assert.ok(Object.keys(files).every((f) => TAB_FILE.test(f)), "a .md here would show up as a blog post");
  assert.ok(!JSON.stringify(resume).includes("# Hi"));
  const again = unpack(resume, { strict: true, file: (name) => (files[name] === undefined ? null : { content: files[name] }) });
  delete again.$schema;
  delete again.meta.lastModified;
  assert.deepEqual(again, inApp());
  assert.deepEqual(unpack(again), again); // safe to run twice
});

test("someone's own resume.json: only what they edited changes", () => {
  const theirs = {
    $schema: "https://example.com/schema.json",
    work: [{ name: "Acme", position: "Dev", endDate: null, summary: "", x_custom: { a: 1 } }, { name: "Beta", highlights: [] }],
    basics: { name: "Ada", phone: "", image: "", location: { address: "", city: "KL" }, summary: "Old" },
    projects: [{ name: "P", image: "https://e.com/theirs.png" }],
    references: [],
    meta: { theme: "elegant", canonical: "https://e.com/resume.json", version: "v1.0.0", another_tool: { on: true } },
  };
  const edited = prune(unpack(theirs)); // as the editor does
  assert.equal(edited.work[0].endDate, undefined);
  edited.basics.summary = "New";
  const { resume } = pack(edited, { before: theirs, now: NOW });
  const expected = structuredClone(theirs);
  expected.basics.summary = "New";
  expected.meta.lastModified = "2026-05-01T10:20:30Z";
  assert.equal(JSON.stringify(resume), JSON.stringify(expected)); // the same order too
});

test("a file with no settings of ours gets none", () => {
  const { resume } = pack({ basics: { name: "Ada" } }, { before: { basics: { name: "Ada" } }, now: NOW });
  assert.deepEqual(resume, { basics: { name: "Ada" }, meta: { lastModified: "2026-05-01T10:20:30Z" } });
});

test("a cleared field goes, and a changed image moves to our block", () => {
  const before = { basics: { name: "Ada", phone: "1" }, projects: [{ name: "P", image: "https://e.com/a.png" }] };
  const { resume } = pack({ basics: { name: "Ada" }, projects: [{ name: "P", image: "https://e.com/b.png" }] }, { before });
  assert.deepEqual(resume.basics, { name: "Ada" });
  assert.deepEqual(resume.projects, [{ name: "P" }]);
  assert.deepEqual(resume.meta[CONFIG_KEY].projects.images, { P: ["https://e.com/b.png"] });
});

test("files saved before this format still open the same", () => {
  const old = { projects: [{ name: "P", image: "https://e.com/a.png" }], meta: { [CONFIG_KEY]: [{ tabs: [{ label: "T", type: "markdown", content: "x" }] }] } };
  assert.deepEqual(unpack(old, { strict: true }), old);
});

test("the editor refuses a file from a newer version; visitors still see it", () => {
  const newer = { basics: { name: "A" }, meta: { [CONFIG_KEY]: { version: CONFIG_VERSION + 1, theme: { mode: "dark" } } } };
  assert.throws(() => unpack(newer, { strict: true }), /newer version/);
  assert.deepEqual(normalizeConfig(unpack(newer).meta).warnings, []);
});
