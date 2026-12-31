// What search engines read about the site's own pages: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { siteMeta } from "../services/site-meta.js";
import { CRAWLER_RE } from "../services/post-meta.js";
import { HOME, PAGES } from "../../public/scripts/site-text.js";

const read = (file) => readFileSync(new URL(`../../public/${file}`, import.meta.url), "utf8");
const ORIGIN = "https://site.test";

test("search: home and docs have their own title and description, short enough to show whole", () => {
  const pages = Object.values(PAGES);
  for (const key of ["title", "description"]) assert.equal(new Set(pages.map((p) => p[key])).size, pages.length, key);
  for (const { title, description } of pages) {
    assert.ok(title.length <= 65, `${title.length}: ${title}`);
    assert.ok(description.length <= 160, `${description.length}: ${description}`);
  }
});

test("search: only our own pages, each with one address", () => {
  assert.match(siteMeta("/", ORIGIN).head, /rel="canonical" href="https:\/\/site\.test\/"/);
  for (const path of ["/docs", "/docs/"]) assert.match(siteMeta(path, ORIGIN).head, /rel="canonical" href="https:\/\/site\.test\/docs"/);
  for (const path of ["/octocat", "/preview", "/edit", "/constructor", "/octocat/docs"]) assert.equal(siteMeta(path, ORIGIN), null, path);
});

test("search: the home page's text comes with the HTML, and its data is valid", () => {
  const { head, body } = siteMeta("/", ORIGIN);
  assert.equal(body.match(/<h1>/g).length, 1);
  assert.ok(body.includes(HOME.lead) && HOME.features.every((f) => body.includes(f.title)));
  const data = JSON.parse(head.match(/<script type="application\/ld\+json">(.*)<\/script>/)[1]);
  assert.deepEqual(data["@graph"].map((x) => x["@type"]), ["WebSite", "WebApplication"]);
});

test("search: Google's inspection tool and AI assistants count as crawlers", () => {
  for (const ua of ["Mozilla/5.0 (compatible; Google-InspectionTool/1.0;)", "Mozilla/5.0; compatible; ChatGPT-User/1.0", "Claude-User/1.0", "Mozilla/5.0 (compatible; Googlebot/2.1)", "Mozilla/5.0 (compatible; bingbot/2.0)"]) assert.ok(CRAWLER_RE.test(ua), ua);
});

test("search: robots.txt blocks the editor and the preview, not people whose name starts the same", () => {
  const robots = read("robots.txt");
  const rules = [...robots.matchAll(/^Disallow: (.+)$/gm)].map(([, rule]) => rule.trim());
  const blocked = (path) => rules.some((r) => (r.endsWith("$") ? path === r.slice(0, -1) : path.startsWith(r)));
  for (const path of ["/edit", "/edit/post", "/preview", "/preview/view"]) assert.ok(blocked(path), path);
  for (const path of ["/", "/docs", "/editor-jane", "/previewer", "/octocat/blog"]) assert.ok(!blocked(path), path);
  const sitemap = robots.match(/^Sitemap: (.+)$/m)[1].trim();
  const listed = [...read("sitemap.xml").matchAll(/<loc>(.*?)<\/loc>/g)].map(([, url]) => new URL(url));
  assert.ok(listed.every((url) => url.origin === new URL(sitemap).origin));
  for (const path of Object.keys(PAGES)) assert.ok(listed.some((url) => url.pathname === path), path);
});
