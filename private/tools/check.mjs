// ============================================================================
// STATIC CHECKS — zero dependencies. `node private/tools/check.mjs` or via node --test.
// - every relative import in public/scripts resolves
// - HTML is CSP-safe: no inline event handlers, no inline <script> code
// - colors come only from the token block (style.css) — resume themes and
//   the logo excepted, since they must look like their originals
// - every @import in styles/style.css exists
// - visitors never download the editor (scripts/edit), the AI or the resume themes
// - index.html preloads exactly what a visitor loads, and sw.js has the current
//   fingerprint of every file it saves. After any change in public/: --fix
// ============================================================================

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, dirname, relative, resolve, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PUBLIC = join(ROOT, "public");

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const rel = (p) => relative(ROOT, p).replace(/\\/g, "/");

export function checkImports(files = walk(join(PUBLIC, "scripts")).filter((f) => extname(f) === ".js")) {
  const problems = [];
  const re = /(?:^|\n)\s*(?:import|export)\s[^"'`]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;
  for (const file of files) {
    const src = readFileSync(file, "utf8");
    for (const m of src.matchAll(re)) {
      const spec = m[1] || m[2];
      if (!spec.startsWith(".")) continue;
      if (!existsSync(resolve(dirname(file), spec))) problems.push(`${rel(file)}: import "${spec}" not found`);
    }
  }
  return problems;
}

// sandbox.html runs untrusted demo HTML at an opaque origin with its own CSP
export function checkHtml(files = walk(PUBLIC).filter((f) => extname(f) === ".html" && !f.endsWith("sandbox.html"))) {
  const problems = [];
  for (const file of files) {
    const src = readFileSync(file, "utf8");
    for (const m of src.matchAll(/<[a-z][^>]*\son[a-z]+\s*=/gi)) problems.push(`${rel(file)}: inline event handler (${m[0].slice(0, 40)}…)`);
    for (const m of src.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      if (!/\bsrc=/.test(m[1]) && !/type=["']application\/(ld\+)?json["']/.test(m[1]) && m[2].trim()) {
        problems.push(`${rel(file)}: inline <script> code (blocked by the CSP)`);
      }
    }
  }
  return problems;
}

const COLOR_RE = /#[0-9a-f]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\(/gi;

/** The stylesheets the app actually loads: style.css and what it @imports. */
function loadedStyles(entry = join(PUBLIC, "styles", "style.css")) {
  const src = readFileSync(entry, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const parts = [...src.matchAll(/@import\s+(?:url\()?["']([^"')?]+)/g)].map((m) => resolve(dirname(entry), m[1])).filter(existsSync);
  return [entry, ...parts];
}

export function checkColors(files = [...loadedStyles(), join(PUBLIC, "styles", "edit.css"), join(PUBLIC, "styles", "ai.css")]) {
  const problems = [];
  for (const file of files) {
    let src = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    if (file.endsWith(`${"styles"}${file.includes("\\") ? "\\" : "/"}style.css`)) {
      // Token block + its static fallback are the only place colors are defined
      src = src.replace(/--(base|core|accent|variant|surface|depth|optimal|risky|fatal|prime):[^;]+;/g, "");
      src = src.replace(/@supports not[\s\S]*?\n\}/g, "");
    }
    src.split("\n").forEach((line, i) => {
      if (COLOR_RE.test(line)) problems.push(`${rel(file)}:${i + 1}: hard-coded color: ${line.trim()}`);
      COLOR_RE.lastIndex = 0;
    });
  }
  return problems;
}

export function checkCssImports(file = join(PUBLIC, "styles", "style.css")) {
  const problems = [];
  const src = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of src.matchAll(/@import\s+(?:url\()?["']([^"')]+)/g)) {
    const path = m[1].split("?")[0];
    if (/^https?:/.test(path)) continue;
    if (!existsSync(resolve(dirname(file), path))) problems.push(`${rel(file)}: @import "${path}" not found`);
  }
  return problems;
}

/** What every visitor's browser loads before anything shows: index.js and all it imports (not import(), which is on demand). */
export function visitorScripts(entry = join(PUBLIC, "scripts", "index.js")) {
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file) || !existsSync(file)) return;
    seen.add(file);
    for (const m of readFileSync(file, "utf8").matchAll(/^(?:import|export)\b[^;"'`(]*?(?:from\s*|import\s*)["'](\.[^"'?]+)/gm)) visit(resolve(dirname(file), m[1]));
  };
  visit(entry);
  return [...seen];
}

const url = (file) => "/" + relative(PUBLIC, file).replace(/\\/g, "/");

/** Visitors never download the editor or the AI: those load on demand (scripts/editing.js). */
export function checkVisitorSize() {
  return visitorScripts().map(url).filter((u) => /^\/scripts\/(edit|ai|resume)\//.test(u))
    .map((u) => `${u.slice(1)}: loaded by every visitor; use import() (see scripts/editing.js)`);
}

const PRELOAD_RE = /( *<!-- preload:start[^\n]*\n)([\s\S]*?)( *<!-- preload:end -->)/;

/** The page names all those files up front, so the browser fetches them together, not one import after another. */
function preloadLinks() {
  const css = readFileSync(join(PUBLIC, "styles", "style.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const styles = [...css.matchAll(/@import\s+(?:url\()?["']([^"')]+)/g)].map((m) => `  <link rel="preload" as="style" href="/styles/${m[1]}">\n`);
  const scripts = visitorScripts().slice(1).map((f) => `  <link rel="modulepreload" href="${url(f)}">\n`);
  return [...styles, ...scripts].join("");
}

export function checkPreloads() {
  const found = readFileSync(join(PUBLIC, "index.html"), "utf8").replace(/\r\n/g, "\n").match(PRELOAD_RE);
  return found?.[2] === preloadLinks() ? [] : ["index.html: the preload list is out of date; run node private/tools/check.mjs --fix"];
}

const SW_RE = /(\/\/ Generated: node [^\n]*\n)([\s\S]*?)(\/\/ End of the generated part)/;
const VERSION_RE = /(<meta name="mz-version" content=")([^"]*)(")/;

/** What a visitor needs offline. */
function cacheList() {
  const html = readFileSync(join(PUBLIC, "index.html"), "utf8");
  const versioned = (u) => html.match(new RegExp(`"(${u.replace(/\./g, "\\.")}\\?v=\\d+)"`))?.[1] || u;
  const fixed = ["/index.html", "/manifest.json", "/assets/images/logo.svg", "/markup/sandbox.html"];
  return [...fixed, ...loadedStyles().map(url).map(versioned), ...visitorScripts().map(url).map(versioned)];
}

/** And the rest of the app, for people who are signed in or installed it. Not the AI: it's switched off, and needs a connection. */
function restList() {
  const visitors = new Set(visitorScripts());
  const scripts = walk(join(PUBLIC, "scripts")).filter((f) => extname(f) === ".js" && !visitors.has(f)).map(url).filter((u) => !u.startsWith("/scripts/ai/")).sort();
  const editCss = readFileSync(join(PUBLIC, "scripts", "styles.js"), "utf8").match(/edit\.css\?v=\d+/)[0];
  return [`/styles/${editCss}`, ...walk(join(PUBLIC, "assets", "images", "themes")).map(url), ...scripts];
}

/** A file's fingerprint: of the bytes the site serves (git keeps text with \n, Windows may not). */
const hashOf = (data) => createHash("sha256").update(data).digest("hex").slice(0, 12);
const textOf = (file) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");
function fingerprint(u) {
  const file = join(PUBLIC, u.split("?")[0]);
  return hashOf(/\.(webp|png|jpe?g|ico)$/.test(file) ? readFileSync(file) : textOf(file));
}

/** The generated part of sw.js, and the version: it changes with any file it covers, with the page and with sw.js. */
function swLists() {
  const page = textOf(join(PUBLIC, "index.html")).replace(VERSION_RE, "$1$3");
  const code = textOf(join(PUBLIC, "sw.js")).replace(SW_RE, "$1$3");
  const lines = (list) => list.map((u) => `  "${u}": "${u === "/index.html" ? "says its version" : fingerprint(u)}",\n`).join("");
  const [first, rest] = [lines(cacheList()), lines(restList())];
  const version = hashOf(page + code + first + rest);
  return { version, body: `const VERSION = "${version}";
// What a visitor needs, so a portfolio opens offline after one visit
const urlsToCache = {
${first}};
// The rest of the app: the editor, the resume window, the docs. Kept for people
// who are signed in or installed the app (it asks, see app.js); for others, each
// file is kept when first used
const restOfApp = {
${rest}};
` };
}

export function checkSwCache() {
  const { version, body } = swLists();
  const fix = "; run node private/tools/check.mjs --fix";
  return [
    ...(textOf(join(PUBLIC, "sw.js")).match(SW_RE)?.[2] === body ? [] : [`sw.js: the saved files' fingerprints are out of date${fix}`]),
    ...(textOf(join(PUBLIC, "index.html")).match(VERSION_RE)?.[2] === version ? [] : [`index.html: its version isn't the one in sw.js${fix}`]),
  ];
}

/** --fix: writes the generated parts (index.html's preloads and version, sw.js's files and version). */
function fixLists() {
  const write = (name, re, body) => {
    const file = join(PUBLIC, name);
    const src = readFileSync(file, "utf8");
    const next = src.replace(/\r\n/g, "\n").replace(re, (_, start, old, end) => start + body + end);
    writeFileSync(file, src.includes("\r\n") ? next.replace(/\n/g, "\r\n") : next);
  };
  write("index.html", PRELOAD_RE, preloadLinks());
  const { version, body } = swLists();
  write("sw.js", SW_RE, body);
  write("index.html", VERSION_RE, version);
}

/** Every script parses (a module that fails to parse blanks the whole page). */
export function checkSyntax() {
  const problems = [];
  for (const file of walk(join(PUBLIC, "scripts")).filter((f) => extname(f) === ".js")) {
    const r = spawnSync(process.execPath, ["--check", "--input-type=module"], { input: readFileSync(file, "utf8"), encoding: "utf8" });
    const where = relative(PUBLIC, file).split(sep).join("/");
    if (r.status) problems.push(`${where}: ${(r.stderr.match(/SyntaxError.*/) || [r.stderr.trim()])[0]}`);
  }
  return problems;
}

export function runAll() {
  return { syntax: checkSyntax(), imports: checkImports(), html: checkHtml(), colors: checkColors(), cssImports: checkCssImports(), visitorSize: checkVisitorSize(), preloads: checkPreloads(), swCache: checkSwCache() };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--fix")) fixLists();
  const results = runAll();
  let failed = 0;
  for (const [name, problems] of Object.entries(results)) {
    console.log(`${problems.length ? "✖" : "✔"} ${name}${problems.length ? ` (${problems.length})` : ""}`);
    for (const p of problems) console.log(`   ${p}`);
    failed += problems.length;
  }
  process.exit(failed ? 1 : 0);
}
