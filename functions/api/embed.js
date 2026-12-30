// GET /api/embed?url=https://… → what a tab needs to show another site (private/services/embed-lookup.js).
// Same-site callers only; answers are cached for a day.
import { allowedUrl, lookup } from "../../private/services/embed-lookup.js";
import { sameSite, json } from "../../private/helpers/http.js";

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
