// ============================================================================
// EVERY PAGE, AND /<user>/feed.xml. Fills the public Google settings into the
// HTML from Pages environment variables, so they're configured per deployment
// instead of committed:
//   GOOGLE_API_KEY    → <meta name="mz-google-api-key">    (visitors read Drive portfolios)
//   GOOGLE_CLIENT_ID  → <meta name="mz-google-client-id">  ("Sign in with Google")
//   CONTACT_REQUESTS_KEY          → <meta name="mz-push-key">          (its public half only, for contact requests)
// None of these is a secret (they end up in the page), but keeping them out of the
// repo lets forks and environments use their own. Link previews and RSS:
// services/post-meta.js. What search engines read of our own pages: site-meta.js.
// ============================================================================

import { withLinkPreview, withFeedLink, feedResponse } from "../services/post-meta.js";
import { withSiteMeta } from "../services/site-meta.js";
import { pushPublicKey } from "../services/push.js";

/** `asset()` is the file, or index.html for a path that isn't one. */
export async function page({ request, asset, env, waitUntil }) {
  const feed = await feedResponse(request, waitUntil, env);
  if (feed) return feed;
  const file = await asset();
  if (!(file.headers.get("content-type") || "").includes("text/html")) return file;
  // Crawlers get the post's or the person's own title, description and image,
  // or, on the home page and the docs, the site's
  const response = withFeedLink(request, await withLinkPreview(request, withSiteMeta(request, file), waitUntil, env));
  const values = {
    "mz-google-api-key": env.GOOGLE_API_KEY,
    "mz-google-client-id": env.GOOGLE_CLIENT_ID,
    "mz-push-key": pushPublicKey(env),
  };
  if (!Object.values(values).some(Boolean)) return response;
  return new HTMLRewriter()
    .on("meta[name]", {
      element(el) {
        const value = values[el.getAttribute("name")];
        if (value) el.setAttribute("content", value);
      },
    })
    .transform(response);
}
