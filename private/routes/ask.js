import { pushEndpoint, pushBody, pushPublicKey, sendPush } from "../services/push.js";
import { sameSite, json, countRecent } from "../helpers/http.js";

/**
 * POST /api/ask { endpoint, body } → forwards a contact request, already
 * encrypted, to one of the owner's devices. Our own pages only, and only a few
 * an hour: per visitor, and per device so nobody can flood an owner.
 */
export async function ask({ request, env }) {
  if (!sameSite(request)) return json({ error: "Only this site can ask." }, 403);
  if (!pushPublicKey(env)) return json({ error: "Contact requests aren't set up on this site." }, 503);
  const text = await request.text();
  let data = null;
  try {
    data = text.length < 10_000 ? JSON.parse(text) : null;
  } catch {
    /* not JSON: refused below */
  }
  const endpoint = pushEndpoint(data?.endpoint);
  const body = pushBody(data?.body);
  if (!endpoint || !body) return json({ error: "That isn't a contact request." }, 400);
  const visitor = request.headers.get("CF-Connecting-IP") || "unknown";
  if ((await countRecent(`ask-from/${visitor}`)) > 15 || (await countRecent(`ask-to/${endpoint.href}`)) > 30) {
    return json({ error: "Too many requests. Try again in an hour." }, 429);
  }
  try {
    return json({ status: await sendPush({ endpoint, body, env, site: new URL(request.url).origin }) });
  } catch {
    return json({ status: "failed" });
  }
}
