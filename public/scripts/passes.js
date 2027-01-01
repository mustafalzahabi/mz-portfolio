// ============================================================================
// PASSES — how someone gets to see a contact detail that's on request
// (contact.js). There is one way, a private link: its owner sends one to someone,
// answers a request with one, or has one in their own PDF. Each is a pass:
//   - a file in the owner's own GitHub or Drive (files.js, passFileName) with
//     the details and an end date, encrypted
//   - its key, which only the recipient has: in the link after the #, which
//     browsers never send to a server
// No file, no details: ending a pass deletes it.
//
// A request travels as a Web Push message, encrypted here for the owner's
// device (RFC 8291). Our server signs and forwards it and can't read it
// (private/services/push.js).
// Web Crypto only: no DOM, no network, so the tests can run it.
// ============================================================================

const text = new TextEncoder();
const EC = { name: "ECDH", namedCurve: "P-256" };

export const toBase64Url = (bytes) => {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
export const fromBase64Url = (s) => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const random = (n) => crypto.getRandomValues(new Uint8Array(n));

/** { id, key }: the file's name and what opens it. */
export const newPass = () => ({ id: [...random(12)].map((b) => b.toString(16).padStart(2, "0")).join(""), key: toBase64Url(random(32)) });

const aesKey = (key, use) => crypto.subtle.importKey("raw", fromBase64Url(key), "AES-GCM", false, [use]);

/** The text of a pass file. data: { until: ISO date or null, values: as contactValues() } */
export async function sealPass(key, data) {
  const iv = random(12);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(key, "encrypt"), text.encode(JSON.stringify(data))));
  return `${toBase64Url([...iv, ...sealed])}\n`;
}

/** What a pass file says, or null when the key isn't its key or it's damaged. */
export async function openPass(key, sealed) {
  try {
    const bytes = fromBase64Url(sealed.trim());
    const data = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, await aesKey(key, "decrypt"), bytes.slice(12))));
    return data && typeof data === "object" ? data : null;
  } catch {
    return null;
  }
}

export const isOver = (until, now = Date.now()) => Boolean(until) && !(Date.parse(until) > now);

/** The end of a link: #see=<id>.<key> */
export const passHash = ({ id, key }) => `#see=${id}.${key}`;
export function readPassHash(hash) {
  const m = String(hash || "").match(/^#see=([0-9a-f]{24})\.([\w-]{43})$/);
  return m ? { id: m[1], key: m[2] } : null;
}

/**
 * A page's HTML with a pass added to its links to the portfolio. What's printed
 * stays the same: themes that print addresses get the plain one.
 * @param {(href: string) => boolean} isOurs
 */
export function linksWithPass(html, isOurs, pass) {
  let found = false;
  const out = html.replace(/(<a\b[^>]*?\s)href="([^"]*)"/g, (all, before, href) => {
    if (!isOurs(href)) return `${before}data-href="${href}" href="${href}"`;
    found = true;
    return `${before}data-href="${href}" href="${href.replace(/#.*$/, "")}${passHash(pass)}"`;
  });
  return found ? out.replace(/attr\(href\)/g, "attr(data-href)") : html;
}

/**
 * A request as a link, for when none of the owner's devices takes notifications:
 * the visitor emails it, and it opens in the app, ready to approve.
 * @param {{ id, key, want: string[], name, email, company, to }} ask
 */
export const askHash = ({ id, key, want, name, email, company, to }) =>
  `#ask=${toBase64Url(new TextEncoder().encode(JSON.stringify({ id, key, want, name, email, company, to })))}`;
/** The request in such a link, or null. The same checks as readAsk() in sw.js: anyone can write one. */
export function readAskHash(hash) {
  try {
    const d = JSON.parse(new TextDecoder().decode(fromBase64Url(/^#ask=([\w-]+)$/.exec(hash || "")[1])));
    if (!/^[0-9a-f]{24}$/.test(d.id) || !/^[\w-]{43}$/.test(d.key)) return null;
    const clip = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");
    const want = ["email", "phone", "address"].filter((k) => Array.isArray(d.want) && d.want.includes(k));
    return want.length ? { id: d.id, key: d.key, name: clip(d.name, 80) || "Someone", email: clip(d.email, 120), company: clip(d.company, 80), note: "", to: clip(d.to, 100), want, at: new Date().toISOString() } : null;
  } catch {
    return null;
  }
}

// ============================================================================
// ENCRYPTING A PUSH MESSAGE for one browser (aes128gcm, RFC 8188 and 8291)
// ============================================================================

function join(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

async function hkdf(salt, secret, info, length) {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

/** Push services take 4096 bytes, of which this much can be the message. */
export const MAX_MESSAGE = 3900;

/**
 * @param {{ p256dh: string, auth: string }} keys a push subscription's own keys
 * @returns {Promise<Uint8Array>} the body to send to its endpoint
 */
export async function sealMessage(keys, message) {
  const body = text.encode(message);
  if (body.length > MAX_MESSAGE) throw new Error("That's too long to send. Shorten your message and try again.");
  const theirs = fromBase64Url(keys.p256dh);
  const salt = random(16);
  const mine = await crypto.subtle.generateKey(EC, true, ["deriveBits"]);
  const own = new Uint8Array(await crypto.subtle.exportKey("raw", mine.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: await crypto.subtle.importKey("raw", theirs, EC, false, []) }, mine.privateKey, 256));
  const secret = await hkdf(fromBase64Url(keys.auth), shared, join(text.encode("WebPush: info\0"), theirs, own), 32);
  const key = await crypto.subtle.importKey("raw", await hkdf(salt, secret, text.encode("Content-Encoding: aes128gcm\0"), 16), "AES-GCM", false, ["encrypt"]);
  const iv = await hkdf(salt, secret, text.encode("Content-Encoding: nonce\0"), 12);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, join(body, Uint8Array.of(2))));
  // salt, record size (4096), our public key's length and value, the message
  return join(salt, Uint8Array.of(0, 0, 16, 0, own.length), own, sealed);
}
