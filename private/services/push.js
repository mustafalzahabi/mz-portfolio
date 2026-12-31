// ============================================================================
// PUSH — hands an encrypted message to the push service of someone's browser
// (Google, Apple, Microsoft or Mozilla), signed as this site (VAPID, RFC 8292).
// The visitor's browser encrypted it for the owner's device
// (public/scripts/passes.js): nothing here can read it, and nothing is kept.
//
// CONTACT_REQUESTS_KEY, a secret in Cloudflare's settings: a P-256 private key as JWK, made
// by private/tools/new-contact-requests-key.mjs. The public half is worked out from it and
// goes into the page. A new key ends every device's subscription.
// ============================================================================

import { toBase64Url, fromBase64Url } from "../../public/scripts/passes.js";

// Only real push services, so this can't be used to call anything else
const SERVICES = [/^fcm\.googleapis\.com$/, /^(updates\.)?push\.services\.mozilla\.com$/, /^[\w-]+\.push\.apple\.com$/, /^[\w-]+\.notify\.windows\.com$/];
const MAX_BODY = 4096;
const FOUR_WEEKS = 28 * 24 * 60 * 60; // the longest a push service keeps a message

const DSA = { name: "ECDSA", namedCurve: "P-256" };
const json64 = (v) => toBase64Url(new TextEncoder().encode(JSON.stringify(v)));

function readKey(env) {
  try {
    const { kty, crv, x, y, d } = JSON.parse(env?.CONTACT_REQUESTS_KEY || "null") || {};
    return kty === "EC" && crv === "P-256" && x && y && d ? { kty, crv, x, y, d } : null;
  } catch {
    return null;
  }
}

/** What browsers subscribe with, or "" when push isn't set up here. */
export function pushPublicKey(env) {
  const k = readKey(env);
  return k ? toBase64Url([4, ...fromBase64Url(k.x), ...fromBase64Url(k.y)]) : "";
}

/** A push service's address, or null for anything else. */
export function pushEndpoint(value) {
  try {
    const u = new URL(String(value));
    return u.protocol === "https:" && !u.port && !u.username && !u.password && SERVICES.some((s) => s.test(u.hostname)) ? u : null;
  } catch {
    return null;
  }
}

/** The encrypted body as sent by the page, or null when it can't be one. */
export function pushBody(value) {
  try {
    const bytes = typeof value === "string" ? fromBase64Url(value) : null;
    return bytes && bytes.length > 100 && bytes.length <= MAX_BODY ? bytes : null;
  } catch {
    return null;
  }
}

/** @returns {Promise<"sent"|"gone"|"failed">} gone: that device no longer takes messages */
export async function sendPush({ endpoint, body, env, site }) {
  const jwk = readKey(env);
  const head = json64({ typ: "JWT", alg: "ES256" });
  const claims = json64({ aud: endpoint.origin, exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60, sub: site });
  const key = await crypto.subtle.importKey("jwk", jwk, DSA, false, ["sign"]);
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(`${head}.${claims}`));
  const res = await fetch(endpoint.href, {
    method: "POST",
    redirect: "manual",
    headers: {
      TTL: String(FOUR_WEEKS),
      Urgency: "high",
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      Authorization: `vapid t=${head}.${claims}.${toBase64Url(signature)}, k=${pushPublicKey(env)}`,
    },
    body,
  });
  return res.ok ? "sent" : res.status === 404 || res.status === 410 ? "gone" : "failed";
}
