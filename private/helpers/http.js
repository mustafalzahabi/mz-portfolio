// Small pieces the routes share.

/** Same-site requests only (a page of this site asking). */
export function sameSite(request) {
  const site = request.headers.get("Sec-Fetch-Site");
  if (site) return site === "same-origin";
  const origin = request.headers.get("Origin");
  return !origin || origin === new URL(request.url).origin;
}

/** A JSON answer. */
export const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "X-Content-Type-Options": "nosniff", ...extra },
});

/**
 * How many times this was called for `name` in about an hour, this one
 * included. Counted in this Cloudflare location's cache, not a database: a
 * brake on abuse, not an exact limit.
 */
export async function countRecent(name) {
  const cache = globalThis.caches?.default;
  if (!cache) return 1;
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(name)); // no address in it as is
  const key = new Request(`https://count.cache/${[...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("")}`);
  const n = (Number(await (await cache.match(key))?.text()) || 0) + 1;
  await cache.put(key, new Response(String(n), { headers: { "Cache-Control": "max-age=3600" } }));
  return n;
}
