// ============================================================================
// EMBEDS — showing another site inside a tab, as much as that site allows.
// 1. Known providers publish embeddable players even when their normal pages
//    refuse framing (YouTube, Vimeo, Spotify, CodePen, Figma, Loom, Google
//    Docs/Slides/Sheets/Maps, gists): their official embed address is used.
// 2. Otherwise /api/embed reads the site's headers and metadata (never its
//    content): an oEmbed player address, whether it may be framed, and its
//    title, description and image for a preview card.
// Nothing here bypasses a site's protection. Pure functions: run in Node too.
// ============================================================================

const ID = /^[\w-]+$/;

/** The provider's official embed address for a link, or "". */
export function officialEmbed(href) {
  let u;
  try {
    u = new URL(href);
  } catch {
    return "";
  }
  if (u.protocol !== "https:") return "";
  const host = u.hostname.replace(/^(www|m)\./, "");
  const parts = u.pathname.split("/").filter(Boolean);
  const q = (k) => u.searchParams.get(k) || "";

  if (host === "youtube.com" || host === "youtu.be" || host === "youtube-nocookie.com") {
    const id = host === "youtu.be" ? parts[0] : parts[0] === "watch" ? q("v") : ["embed", "shorts", "live"].includes(parts[0]) ? parts[1] : "";
    if (id && ID.test(id)) return `https://www.youtube-nocookie.com/embed/${id}`;
    if (parts[0] === "playlist" && ID.test(q("list"))) return `https://www.youtube-nocookie.com/embed/videoseries?list=${q("list")}`;
    return "";
  }
  if (host === "vimeo.com" && /^\d+$/.test(parts[0] || "")) return `https://player.vimeo.com/video/${parts[0]}`;
  if (host === "player.vimeo.com") return u.href;
  if (host === "open.spotify.com" && ["track", "album", "playlist", "episode", "show", "artist"].includes(parts[0]) && ID.test(parts[1] || "")) {
    return `https://open.spotify.com/embed/${parts[0]}/${parts[1]}`;
  }
  if (host === "codepen.io" && parts[1] === "pen" && ID.test(parts[0]) && ID.test(parts[2] || "")) {
    return `https://codepen.io/${parts[0]}/embed/${parts[2]}?default-tab=result`;
  }
  if (host === "figma.com" && ["file", "design", "proto", "board"].includes(parts[0])) {
    return `https://www.figma.com/embed?embed_host=mz-portfolio&url=${encodeURIComponent(u.href)}`;
  }
  if (host === "loom.com" && parts[0] === "share" && ID.test(parts[1] || "")) return `https://www.loom.com/embed/${parts[1]}`;
  if (host === "docs.google.com") {
    const kind = parts[0];
    if (["document", "presentation", "spreadsheets", "forms"].includes(kind) && parts[1] === "d" && parts[2]) {
      if (parts[2] === "e") return u.href; // already published
      const tail = kind === "presentation" ? "embed" : kind === "forms" ? "viewform?embedded=true" : "preview";
      return `https://docs.google.com/${kind}/d/${parts[2]}/${tail}`;
    }
  }
  if (host === "drive.google.com" && parts[0] === "file" && parts[1] === "d" && parts[2]) return `https://drive.google.com/file/d/${parts[2]}/preview`;
  if ((host === "google.com" || host === "maps.google.com") && (parts[0] === "maps" || host === "maps.google.com")) {
    const place = parts[0] === "maps" && parts[1] === "place" ? decodeURIComponent(parts[2] || "").replace(/\+/g, " ") : q("q");
    if (place) return `https://maps.google.com/maps?q=${encodeURIComponent(place)}&output=embed`;
  }
  if (host === "gist.github.com" && parts.length >= 2 && /^[0-9a-f]+$/i.test(parts[1])) return `https://gist.github.com/${parts[0]}/${parts[1]}.pibb`;
  return "";
}

/** Whether these response headers let another site frame the page. */
export function frameableFrom(headers) {
  const get = (k) => (typeof headers.get === "function" ? headers.get(k) : headers[k]) || "";
  const xfo = get("x-frame-options").toLowerCase();
  if (xfo.includes("deny") || xfo.includes("sameorigin")) return false;
  const csp = get("content-security-policy").toLowerCase();
  const fa = csp.split(";").map((d) => d.trim()).find((d) => d.startsWith("frame-ancestors"));
  if (!fa) return true;
  const sources = fa.split(/\s+/).slice(1);
  return sources.includes("*") || sources.includes("https:");
}

/** Title, description, image, icon, site name and an oEmbed endpoint, from the start of a page's HTML. */
export function metaFrom(html, base) {
  const out = { title: "", description: "", image: "", icon: "", siteName: "", oembed: "" };
  const abs = (v) => {
    try {
      const u = new URL(v, base);
      return u.protocol === "https:" ? u.href : "";
    } catch {
      return "";
    }
  };
  const attrs = (tag) => Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => [m[1].toLowerCase(), m[2] ?? m[3]]));
  const clean = (s) => String(s || "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim().slice(0, 300);
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrs(tag);
    const k = (a.property || a.name || "").toLowerCase();
    const v = a.content;
    if (!v) continue;
    if ((k === "og:title" || k === "twitter:title") && !out.title) out.title = clean(v);
    else if ((k === "og:description" || k === "description" || k === "twitter:description") && !out.description) out.description = clean(v);
    else if ((k === "og:image" || k === "twitter:image" || k === "og:image:secure_url") && !out.image) out.image = abs(v);
    else if (k === "og:site_name" && !out.siteName) out.siteName = clean(v);
  }
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const a = attrs(tag);
    const rel = (a.rel || "").toLowerCase();
    if (/\bicon\b/.test(rel) && !out.icon && a.href) out.icon = abs(a.href);
    if (rel === "alternate" && /json\+oembed/i.test(a.type || "") && a.href && !out.oembed) out.oembed = abs(a.href);
  }
  if (!out.title) out.title = clean((html.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1]);
  if (!out.icon) out.icon = abs("/favicon.ico");
  return out;
}

/** The https iframe address inside an oEmbed answer's html (the html itself is never used). */
export function oembedSrc(html) {
  const m = String(html || "").match(/<iframe\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i);
  if (!m) return "";
  try {
    const u = new URL(m[1].replace(/&amp;/g, "&"));
    return u.protocol === "https:" ? u.href : "";
  } catch {
    return "";
  }
}

/**
 * How to show a link: { kind: "frame", src } or { kind: "card", meta }.
 * @param {string} href
 * @param {(href: string) => Promise<object|null>} lookup  /api/embed, or a saved preview
 */
export async function resolveEmbed(href, lookup) {
  const official = officialEmbed(href);
  if (official) return { kind: "frame", src: official, official: true };
  let info = null;
  try {
    info = await lookup(href);
  } catch {
    info = null;
  }
  if (!info) return { kind: "frame", src: href, unsure: true };
  if (info.oembedSrc) return { kind: "frame", src: info.oembedSrc, official: true, meta: info };
  if (info.frameable) return { kind: "frame", src: href, meta: info };
  return { kind: "card", meta: info };
}
