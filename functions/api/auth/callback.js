// GET /api/auth/callback?code&state → back to the app with the token in the #fragment
import { STATE_COOKIE, safeReturn, readCookie, cookie, backTo, isConfigured, tokenFor } from "../../../private/services/github-login.js";

export async function onRequestGet({ request, env }) {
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
