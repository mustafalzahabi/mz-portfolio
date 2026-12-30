import { test } from "node:test";
import assert from "node:assert/strict";
import { officialEmbed, frameableFrom, metaFrom, oembedSrc, resolveEmbed } from "../../public/scripts/embed.js";
import { allowedUrl, lookup } from "../services/embed-lookup.js";
import { sameSite } from "../helpers/http.js";

test("official embeds for known providers", () => {
  assert.equal(officialEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
  assert.equal(officialEmbed("https://youtu.be/dQw4w9WgXcQ?t=3"), "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
  assert.equal(officialEmbed("https://vimeo.com/76979871"), "https://player.vimeo.com/video/76979871");
  assert.equal(officialEmbed("https://open.spotify.com/track/abc123"), "https://open.spotify.com/embed/track/abc123");
  assert.equal(officialEmbed("https://codepen.io/me/pen/xyz"), "https://codepen.io/me/embed/xyz?default-tab=result");
  assert.equal(officialEmbed("https://docs.google.com/document/d/ID1/edit"), "https://docs.google.com/document/d/ID1/preview");
  assert.equal(officialEmbed("https://docs.google.com/presentation/d/ID2/edit"), "https://docs.google.com/presentation/d/ID2/embed");
  assert.equal(officialEmbed("https://gist.github.com/me/0123abcd"), "https://gist.github.com/me/0123abcd.pibb");
  assert.equal(officialEmbed("https://example.com/"), "");
  assert.equal(officialEmbed("http://youtube.com/watch?v=x"), "");
});

test("framing rules from headers", () => {
  assert.equal(frameableFrom({}), true);
  assert.equal(frameableFrom({ "x-frame-options": "DENY" }), false);
  assert.equal(frameableFrom({ "x-frame-options": "SAMEORIGIN" }), false);
  assert.equal(frameableFrom({ "content-security-policy": "default-src 'self'; frame-ancestors 'self'" }), false);
  assert.equal(frameableFrom({ "content-security-policy": "frame-ancestors *" }), true);
  assert.equal(frameableFrom({ "content-security-policy": "default-src 'self'" }), true);
});

test("metadata and oEmbed from HTML", () => {
  const html = `<title>Plain</title><meta property="og:title" content="Nice &amp; Co"><meta name="description" content="Hello">
    <meta property="og:image" content="/img.png"><link rel="icon" href="/f.svg">
    <link rel="alternate" type="application/json+oembed" href="https://x.com/oembed?u=1">`;
  const m = metaFrom(html, "https://x.com/page");
  assert.equal(m.title, "Nice & Co");
  assert.equal(m.description, "Hello");
  assert.equal(m.image, "https://x.com/img.png");
  assert.equal(m.icon, "https://x.com/f.svg");
  assert.equal(m.oembed, "https://x.com/oembed?u=1");
  assert.equal(oembedSrc('<iframe width="1" src="https://p.com/e/1?a=1&amp;b=2"></iframe>'), "https://p.com/e/1?a=1&b=2");
  assert.equal(oembedSrc('<iframe src="javascript:alert(1)"></iframe>'), "");
  assert.equal(oembedSrc("<script>alert(1)</script>"), "");
});

test("SSRF guard and same-site check", () => {
  for (const bad of ["http://a.com", "https://localhost", "https://127.0.0.1", "https://[::1]", "https://10.0.0.1", "https://intranet", "https://a.local", "https://u:p@a.com", "https://a.com:8080", "file:///etc/passwd"]) {
    assert.equal(allowedUrl(bad), null, bad);
  }
  assert.ok(allowedUrl("https://example.org/x"));
  const req = (h) => new Request("https://site.dev/api/embed?url=x", { headers: h });
  assert.equal(sameSite(req({ "Sec-Fetch-Site": "same-origin" })), true);
  assert.equal(sameSite(req({ "Sec-Fetch-Site": "cross-site" })), false);
  assert.equal(sameSite(req({ Origin: "https://evil.dev" })), false);
});

test("lookup: blocked site becomes a card, redirects are checked", async () => {
  const pages = {
    "https://a.com/": new Response('<meta property="og:title" content="A">', { headers: { "Content-Type": "text/html", "X-Frame-Options": "DENY" } }),
    "https://r.com/": new Response(null, { status: 302, headers: { Location: "https://127.0.0.1/" } }),
  };
  const fake = async (u) => pages[u] || new Response("", { status: 404 });
  const a = await lookup(allowedUrl("https://a.com/"), fake);
  assert.equal(a.frameable, false);
  assert.equal(a.title, "A");
  const r = await lookup(allowedUrl("https://r.com/"), fake);
  assert.equal(r.reachable, false);
  const shown = await resolveEmbed("https://a.com/", async () => a);
  assert.equal(shown.kind, "card");
  assert.equal((await resolveEmbed("https://youtu.be/abc", async () => null)).kind, "frame");
});
