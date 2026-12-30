// ============================================================================
// GITHUB SIGN-IN ROUTES. What they do with GitHub: services/github-login.js.
// ============================================================================

import { STATE_COOKIE, safeReturn, readCookie, cookie, backTo, isConfigured, authorizeUrl, tokenFor } from "../services/github-login.js";

/** GET /api/auth/login?return=/edit[&scope=public_repo] → GitHub's authorize page */
export async function login({ request, env }) {
  const url = new URL(request.url);
  const ret = safeReturn(url.searchParams.get("return"));
  if (!isConfigured(env)) {
    return backTo(url.origin, ret, { gh_error: "not_configured" });
  }
  const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  return new Response(null, {
    status: 302,
    headers: { Location: authorizeUrl(env, { origin: url.origin, state: nonce, extra: url.searchParams.get("scope") }), "Set-Cookie": cookie(`${nonce}|${ret}`, 600), "Cache-Control": "no-store" },
  });
}

/** GET /api/auth/callback?code&state → back to the app with the token in the #fragment */
export async function callback({ request, env }) {
  const url = new URL(request.url);
  const [nonce, ret] = readCookie(request, STATE_COOKIE).split("|");
  const path = safeReturn(ret);
  const clear = { "Set-Cookie": cookie("", 0) };
  const fail = (code) => backTo(url.origin, path, { gh_error: code }, clear);

  if (url.searchParams.get("error")) return fail(url.searchParams.get("error") === "access_denied" ? "denied" : "github");
  const code = url.searchParams.get("code");
  if (!code || !nonce || url.searchParams.get("state") !== nonce) return fail("state");
  if (!isConfigured(env)) return fail("not_configured");

  const token = await tokenFor(code, env, url.origin);
  return token ? backTo(url.origin, path, { gh_token: token }, clear) : fail("github");
}
