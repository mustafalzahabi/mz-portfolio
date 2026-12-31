// ============================================================================
// BACKEND ENTRY POINT — which route answers a request. Cloudflare Pages loads it
// through public/_worker.js; public/_routes.json lists the files that skip it.
//
// A new route: a function in routes/ that takes { request, env, waitUntil } and
// returns a Response, and its path below. The work itself goes in services/.
// ============================================================================

import { ask } from "./routes/ask.js";
import { login, callback } from "./routes/auth.js";
import { embed } from "./routes/embed.js";
import { page } from "./routes/page.js";

/** By method. Any other request gets what a file would answer. */
const ROUTES = {
  "GET /api/auth/login": login,
  "GET /api/auth/callback": callback,
  "GET /api/embed": embed,
  "POST /api/ask": ask,
};

export default {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname.replace(/(.)\/$/, "$1");
    const waitUntil = (promise) => ctx.waitUntil(promise);
    const route = `${request.method} ${path}`;
    if (Object.hasOwn(ROUTES, route)) return ROUTES[route]({ request, env, waitUntil });
    return page({ request, env, waitUntil, asset: () => env.ASSETS.fetch(request) });
  },
};
