// ============================================================================
// BACKEND ENTRY POINT — which route answers a request. Cloudflare Pages loads it
// through public/_worker.js; public/_routes.json lists the files that skip it.
//
// A new route: a function in routes/ that takes { request, env, waitUntil } and
// returns a Response, and its path below. The work itself goes in services/.
// ============================================================================

import { login, callback } from "./routes/auth.js";
import { embed } from "./routes/embed.js";
import { page } from "./routes/page.js";

/** GET only. Any other request gets what a file would answer. */
const ROUTES = {
  "/api/auth/login": login,
  "/api/auth/callback": callback,
  "/api/embed": embed,
};

export default {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname.replace(/(.)\/$/, "$1");
    const waitUntil = (promise) => ctx.waitUntil(promise);
    if (request.method === "GET" && Object.hasOwn(ROUTES, path)) return ROUTES[path]({ request, env, waitUntil });
    return page({ request, env, waitUntil, asset: () => env.ASSETS.fetch(request) });
  },
};
