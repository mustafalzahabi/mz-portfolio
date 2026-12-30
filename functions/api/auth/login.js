// GET /api/auth/login?return=/edit[&scope=public_repo] → GitHub's authorize page
import { safeReturn, cookie, backTo, isConfigured, authorizeUrl } from "../../../private/services/github-login.js";

export async function onRequestGet({ request, env }) {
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
