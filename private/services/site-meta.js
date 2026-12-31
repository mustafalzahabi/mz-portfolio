// ============================================================================
// WHAT SEARCH ENGINES READ about the site's own pages, home and docs (routes/page.js).
// Every address answers with the same index.html, and only Google runs the app
// reliably. So a crawler gets the page's own title, description, address and
// text with the HTML. They're the words the page shows people, from one place:
// public/scripts/site-text.js. Portfolios and posts: post-meta.js.
// ============================================================================

import { HOME, PAGES, SITE_NAME } from "../../public/scripts/site-text.js";
import { CRAWLER_RE, esc } from "./post-meta.js";

const SOURCE = "https://github.com/mustafalzahabi/mz-portfolio";

/** The home page as plain HTML. The app replaces it when it runs. */
function homeHtml() {
  const list = (tag, items) => `<${tag}>${items.map(([title, text]) => `<li><h3>${esc(title)}</h3><p>${esc(text)}</p></li>`).join("")}</${tag}>`;
  return `<main><h1>${esc(HOME.title.join(""))}</h1><p>${esc(HOME.lead)}</p>`
    + `<h2>${esc(HOME.featuresTitle)}</h2><p>${esc(HOME.featuresText)}</p>${list("ul", HOME.features.map((f) => [f.title, f.text]))}`
    + `<h2>${esc(HOME.stepsTitle)}</h2>${list("ol", HOME.steps)}`
    + `<p><a href="/docs">Docs</a> · <a href="/privacy">Privacy</a> · <a href="${SOURCE}">Source</a></p></main>`;
}

/** What to add for a path of the site's own, or null: { title, description, head, body }. */
export function siteMeta(pathname, origin) {
  const path = pathname.replace(/(.)\/$/, "$1");
  const page = Object.hasOwn(PAGES, path) ? PAGES[path] : null;
  if (!page) return null;
  const home = `${origin}/`;
  const about = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebSite", "@id": `${home}#site`, name: SITE_NAME, url: home },
      {
        "@type": "WebApplication", name: SITE_NAME, url: home, description: PAGES["/"].description,
        applicationCategory: "BusinessApplication", operatingSystem: "Any", isAccessibleForFree: true,
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" }, sameAs: [SOURCE],
      },
    ],
  };
  const address = esc(origin + path);
  return {
    ...page,
    image: `${origin}/assets/images/icons/icon-512.png`,
    head: `<link rel="canonical" href="${address}"><meta property="og:url" content="${address}">`
      + (path === "/" ? `<script type="application/ld+json">${JSON.stringify(about).replace(/</g, "\\u003c")}</script>` : ""),
    body: path === "/" ? homeHtml() : "",
  };
}

/** The page with that filled in, for a crawler. Anyone else gets it as it is. */
export function withSiteMeta(request, response) {
  if (!CRAWLER_RE.test(request.headers.get("user-agent") || "")) return response;
  const url = new URL(request.url);
  const meta = siteMeta(url.pathname, url.origin);
  if (!meta) return response;
  const values = {
    description: meta.description,
    "og:title": meta.title,
    "og:description": meta.description,
    "og:image": meta.image,
  };
  const fill = (attribute) => ({ element(el) { const v = values[el.getAttribute(attribute)]; if (v) el.setAttribute("content", v); } });
  return new HTMLRewriter()
    .on("head", { element(el) { el.append(meta.head, { html: true }); } })
    .on("title", { element(el) { el.setInnerContent(meta.title); } })
    .on("meta[property]", fill("property"))
    .on("meta[name]", fill("name"))
    .on("#app", { element(el) { if (meta.body) el.setInnerContent(meta.body, { html: true }); } })
    .transform(response);
}
