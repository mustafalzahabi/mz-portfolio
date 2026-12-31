// ============================================================================
// LINK PREVIEWS AND RSS (routes/page.js). Crawlers (LinkedIn, Slack, X, …) don't run the app's
// JavaScript, so every portfolio would otherwise share the generic site card.
// For crawler requests only, the page route reads the owner's public files and
// fills title, description and image into the page's existing meta tags:
//   /<github-user>/blog/<slug>     the post's
//   /<github-user or drive-id>/…   the person's, the same the page itself sets
//                                  (updateHead in scripts/app.js)
// What it looked up is cached for an hour.
// ============================================================================

import { parseFrontmatter } from "../../public/scripts/utils.js";
import { postFields, postPath } from "../../public/scripts/posts.js";
import { normalizeConfig } from "../../public/scripts/config.js";
import { parsePath } from "../../public/scripts/router.js";

export const CRAWLER_RE =
  /bot\b|crawler|spider|facebookexternalhit|linkedin|slack|twitter|discord|whatsapp|telegram|skype|embedly|pinterest|redditbot|mastodon|bluesky|preview|inspectiontool|(chatgpt|claude|perplexity)-user/i;

// /<user>/blog/<post> or /<user>/blog/<series>/<post>
const POST_PATH_RE = /^\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/blog\/(?:[^/]+\/)?([^/]+)\/?$/;

/** { user, slug } for a blog post path, else null. */
export function matchPostPath(pathname) {
  const m = String(pathname).match(POST_PATH_RE);
  if (!m) return null;
  try {
    return { user: m[1], slug: decodeURIComponent(m[2]).toLowerCase() };
  } catch {
    return null;
  }
}

/** The first absolute http(s) picture of a post: cover, else first image in the text. */
export function absoluteImage(fields, body) {
  const candidates = [fields.image, body.match(/!\[[^\]]*\]\(\s*<?([^)\s>]+)/)?.[1]];
  return candidates.find((u) => /^https:\/\//i.test(u || "")) || "";
}

/** slug → { title, description, image } for every published Markdown gist. */
export async function buildIndex(gists, fetchText) {
  const index = {};
  const candidates = gists.filter((g) => Object.keys(g.files || {}).some((n) => /\.md$/i.test(n)));
  await Promise.all(
    candidates.slice(0, 100).map(async (gist) => {
      const file = Object.values(gist.files).find((f) => /\.md$/i.test(f.filename));
      const content = await fetchText(file.raw_url).catch(() => "");
      if (!content) return;
      const { metadata, body } = parseFrontmatter(content);
      const fields = postFields(metadata, { body, filename: file.filename, fallbackTitle: gist.description, created: gist.created_at });
      if (fields.draft || index[fields.slug]) return;
      index[fields.slug] = { title: fields.title, description: fields.description, image: absoluteImage(fields, body), date: fields.date, path: postPath(fields) };
    }),
  );
  return index;
}

export const esc = (s) => String(s).replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]);

/** RSS 2.0 for an owner's posts, newest first. */
export function rssFeed(index, { origin, user }) {
  const base = `${origin}/${encodeURIComponent(user)}`;
  const items = Object.entries(index)
    .sort(([, a], [, b]) => String(b.date).localeCompare(String(a.date)))
    .map(([slug, p]) => {
      const link = `${base}/blog/${(p.path || slug).split("/").map(encodeURIComponent).join("/")}`;
      const date = new Date(p.date);
      return [
        "<item>",
        `<title>${esc(p.title)}</title>`,
        `<link>${esc(link)}</link>`,
        `<guid isPermaLink="true">${esc(link)}</guid>`,
        p.description ? `<description>${esc(p.description)}</description>` : "",
        Number.isNaN(date.getTime()) ? "" : `<pubDate>${date.toUTCString()}</pubDate>`,
        "</item>",
      ].join("");
    });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${esc(user)} — Blog</title><link>${esc(base)}/blog</link><description>Posts by ${esc(user)}</description><atom:link href="${esc(base)}/feed.xml" rel="self" type="application/rss+xml"/>${items.join("")}</channel></rss>`;
}

const FEED_PATH_RE = /^\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/feed\.xml$/;

/** The RSS response for /<github-user>/feed.xml, else null. */
export async function feedResponse(request, waitUntil, env = {}) {
  const url = new URL(request.url);
  const m = url.pathname.match(FEED_PATH_RE);
  if (!m) return null;
  const index = await cachedIndex(m[1], waitUntil, env).catch(() => null);
  // GitHub didn't answer: "try later", so a feed reader doesn't take the blog for gone
  if (!index) return new Response("The blog can't be read right now.", { status: 503, headers: { "Retry-After": "900", "Cache-Control": "no-store" } });
  if (!Object.keys(index).length) return new Response("No posts found.", { status: 404 });
  return new Response(rssFeed(index, { origin: url.origin, user: m[1] }), {
    headers: { "Content-Type": "application/rss+xml; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}

/** Feed readers find the feed from a <link rel="alternate"> on the blog pages. */
export function withFeedLink(request, response) {
  const m = new URL(request.url).pathname.match(/^\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/blog(?:\/[^/]+){0,2}\/?$/);
  if (!m) return response;
  return new HTMLRewriter()
    .on("head", { element(el) { el.append(`<link rel="alternate" type="application/rss+xml" title="Blog" href="/${m[1]}/feed.xml">`, { html: true }); } })
    .transform(response);
}

/**
 * GitHub's API, read as this site's own OAuth app when it's set up: 5,000
 * requests an hour instead of the 60 that every anonymous caller on this
 * server's address shares. Only public data; no one's account is involved.
 */
export async function github(path, env = {}, fetchImpl = fetch) {
  const headers = { Accept: "application/vnd.github+json", "User-Agent": "mz-portfolio" };
  const url = `https://api.github.com${path}`;
  if (env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET) {
    const res = await fetchImpl(url, { headers: { ...headers, Authorization: `Basic ${btoa(`${env.GITHUB_CLIENT_ID}:${env.GITHUB_CLIENT_SECRET}`)}` } });
    if (res.status !== 401) return res; // 401: the credentials are wrong, not the request
  }
  return fetchImpl(url, { headers });
}

/** cached(key, load): what load() returned, kept for an hour. null isn't kept. */
async function cached(name, waitUntil, load) {
  const cache = caches.default;
  const key = new Request(`https://post-meta.internal/${name}`);
  const hit = await cache.match(key);
  if (hit) return hit.json();
  const value = await load();
  if (value) waitUntil(cache.put(key, new Response(JSON.stringify(value), { headers: { "Content-Type": "application/json", "Cache-Control": "max-age=3600" } })));
  return value;
}

/** The user's post index; {} when they have none, null when GitHub couldn't be read. */
const cachedIndex = (user, waitUntil, env) => cached(user.toLowerCase(), waitUntil, async () => {
  const res = await github(`/users/${user}/gists?per_page=100`, env);
  if (!res.ok) return res.status === 404 ? {} : null;
  const gists = await res.json();
  return buildIndex(Array.isArray(gists) ? gists : [], async (url) => {
    const r = await fetch(url, { headers: { "User-Agent": "mz-portfolio" } });
    return r.ok ? r.text() : "";
  });
});

/** The portfolio a path belongs to: { type: "gh" | "gd", id }, or null (home, docs, preview, files). */
export function matchPortfolio(pathname) {
  if (/\.[a-z0-9]+$/i.test(pathname)) return null;
  const at = parsePath(pathname, "/");
  if (at.view !== "portfolio" || at.preview || at.sub.name === "missing") return null;
  return { type: at.source === "gd" ? "gd" : "gh", id: at.id };
}

/** A person's card from their resume.json; "image" is what stands in for a photo that isn't a normal image link. */
export function personCard(resume, { image = "" } = {}) {
  const b = resume?.basics || {};
  const { config } = normalizeConfig(resume?.meta || {});
  const text = (v) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
  const name = text(b.name);
  if (!name && !config.seo.title) return null;
  const label = text(b.label);
  // An uploaded photo on GitHub is a text file (images.js), which a crawler can't show
  const photo = [config.seo.image, config.profile.photo, b.image].find((u) => /^https:\/\//i.test(u || "") && !/\.txt$/i.test(u));
  return {
    title: config.seo.title || (label ? `${name} — ${label}` : name),
    description: (config.seo.description || text(b.summary) || `${name}'s portfolio`).slice(0, 300),
    image: photo || image,
  };
}

const cachedPerson = ({ type, id }, origin, waitUntil, env) => cached(`person/${type}/${id}`, waitUntil, async () => {
  if (type === "gh") {
    const res = await github(`/users/${id}/gists?per_page=100`, env);
    if (!res.ok) return null;
    // The same choice as the app: the gist with a resume.json that changed last
    const gist = (await res.json()).filter((g) => g.files?.["resume.json"]).sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))[0];
    if (!gist) return null;
    const file = await fetch(gist.files["resume.json"].raw_url, { headers: { "User-Agent": "mz-portfolio" } });
    return file.ok ? personCard(await file.json(), { image: gist.owner?.avatar_url || "" }) : null;
  }
  if (!env.GOOGLE_API_KEY) return null;
  // The key may be locked to this site's address, so the request says where it's from
  const drive = (path) => fetch(`https://www.googleapis.com/drive/v3/files${path}&supportsAllDrives=true&key=${encodeURIComponent(env.GOOGLE_API_KEY)}`, { headers: { Referer: `${origin}/` } });
  const list = await drive(`?q=${encodeURIComponent(`'${id}' in parents and name = 'resume.json' and trashed = false`)}&fields=files(id)&includeItemsFromAllDrives=true`);
  const file = await drive(`/${encodeURIComponent((list.ok && (await list.json()).files?.[0]?.id) || id)}?alt=media`);
  return file.ok ? personCard(await file.json()) : null;
});

/** Rewrites the page's meta tags for a crawler visiting a portfolio; any failure leaves the page as it was. */
export async function withLinkPreview(request, response, waitUntil, env = {}) {
  if (!CRAWLER_RE.test(request.headers.get("user-agent") || "")) return response;
  const url = new URL(request.url);
  const post = matchPostPath(url.pathname);
  const person = matchPortfolio(url.pathname);
  let meta;
  let isPost = false;
  try {
    if (post) meta = (await cachedIndex(post.user, waitUntil, env))?.[post.slug];
    isPost = Boolean(meta);
    if (!meta && person) meta = await cachedPerson(person, url.origin, waitUntil, env);
  } catch {
    return response;
  }
  if (!meta) return response;
  const title = meta.title;
  const description = meta.description || title;
  // Tags the page doesn't have yet are added at the end of <head>
  const address = esc(url.origin + url.pathname);
  const missing = [`<link rel="canonical" href="${address}">`, `<meta property="og:url" content="${address}">`];
  const props = {
    "og:title": title,
    "og:description": description,
    "og:type": isPost ? "article" : "profile",
    ...(meta.image ? { "og:image": meta.image } : {}),
  };
  const names = {
    description,
    ...(meta.image && isPost ? { "twitter:card": "summary_large_image" } : {}),
  };
  return new HTMLRewriter()
    .on("head", { element(el) { el.append(missing.join(""), { html: true }); } })
    .on("title", { element(el) { el.setInnerContent(title); } })
    .on("meta[property]", { element(el) { const v = props[el.getAttribute("property")]; if (v) el.setAttribute("content", v); } })
    .on("meta[name]", { element(el) { const v = names[el.getAttribute("name")]; if (v) el.setAttribute("content", v); } })
    .transform(response);
}
