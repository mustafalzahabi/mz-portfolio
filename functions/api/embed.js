// ============================================================================
// GET /api/embed?url=https://…  — what a tab needs to show another site.
// Reads only the site's response headers and the first 256 KB of its HTML,
// and answers { frameable, title, description, image, icon, siteName,
// oembedSrc }. It never serves, rewrites or proxies the site, never strips its
// headers and never sends cookies: a site that refuses framing gets a preview
// card instead. Same-site callers only; public, private-network and odd hosts
// are refused (SSRF guard); results are cached for a day.
// ============================================================================

import { frameableFrom, metaFrom, oembedSrc } from "../../public/scripts/embed.js";

const MAX_BYTES = 256 * 1024;
const TIMEOUT = 5000;
const UA = "Mozilla/5.0 (compatible; mz-portfolio-embed/1.0; link preview)";

/** Only public https hosts by name: no IP literals, localhost, .local/.internal or single labels. */
export function allowedUrl(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password) return null;
  if (u.port && u.port !== "443") return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!host.includes(".")) return null;
  if (/^[\d.]+$/.test(host) || host.startsWith("[") || host.includes(":")) return null;
  if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp|arpa|test|invalid|example)$/.test(host)) return null;
  return u;
}

/** Same-site requests only (a page of this site asking). */
export function sameSite(request) {
  const site = request.headers.get("Sec-Fetch-Site");
  if (site) return site === "same-origin";
  const origin = request.headers.get("Origin");
  return !origin || origin === new URL(request.url).origin;
}

async function readStart(res) {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  while (size < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
  }
  reader.cancel().catch(() => {});
  const all = new Uint8Array(Math.min(size, MAX_BYTES));
  let at = 0;
  for (const c of chunks) {
    const part = c.subarray(0, Math.max(0, all.length - at));
    all.set(part, at);
    at += part.length;
  }
  return new TextDecoder().decode(all);
}

/** fetch with a timeout and redirects followed by hand, each hop checked again. */
async function fetchChecked(url, fetchImpl, accept) {
  let current = url;
  for (let hop = 0; hop <= 3; hop++) {
    const res = await fetchImpl(current.href, {
      redirect: "manual",
      headers: { "User-Agent": UA, Accept: accept },
      signal: AbortSignal.timeout(TIMEOUT),
      cf: { cacheTtl: 3600 },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("Location")) {
      const next = allowedUrl(new URL(res.headers.get("Location"), current).href);
      if (!next) return null;
      current = next;
      continue;
    }
    return { res, url: current };
  }
  return null;
}

export async function lookup(url, fetchImpl = fetch) {
  const got = await fetchChecked(url, fetchImpl, "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5");
  if (!got || !got.res.ok) return { frameable: false, title: "", description: "", image: "", icon: "", siteName: url.hostname, oembedSrc: "", reachable: false };
  const type = got.res.headers.get("Content-Type") || "";
  const html = /html/i.test(type) ? await readStart(got.res) : "";
  const meta = metaFrom(html, got.url.href);
  let src = "";
  const oe = meta.oembed && allowedUrl(meta.oembed);
  if (oe) {
    try {
      const o = await fetchChecked(oe, fetchImpl, "application/json");
      if (o?.res.ok) src = oembedSrc((await o.res.json())?.html);
    } catch {
      src = "";
    }
  }
  return {
    frameable: frameableFrom(got.res.headers),
    title: meta.title,
    description: meta.description,
    image: meta.image,
    icon: meta.icon,
    siteName: meta.siteName || got.url.hostname.replace(/^www\./, ""),
    oembedSrc: src,
    reachable: true,
  };
}

const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "X-Content-Type-Options": "nosniff", ...extra },
});

export async function onRequestGet({ request, waitUntil }) {
  if (!sameSite(request)) return json({ error: "Only this site can ask." }, 403);
  const url = allowedUrl(new URL(request.url).searchParams.get("url") || "");
  if (!url) return json({ error: "Give a public https:// address." }, 400);
  const cache = caches.default;
  const key = new Request(`https://embed.cache/${encodeURIComponent(url.href)}`);
  const hit = await cache.match(key);
  if (hit) return hit;
  let body;
  try {
    body = await lookup(url);
  } catch {
    return json({ error: "The site didn't answer." }, 502);
  }
  const res = json(body, 200, { "Cache-Control": "public, max-age=86400" });
  waitUntil(cache.put(key, res.clone()));
  return res;
}
