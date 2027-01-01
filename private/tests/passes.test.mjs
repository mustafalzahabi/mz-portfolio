// Private links and contact requests (passes.js, services/push.js, routes/ask.js)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import vm from "node:vm";
import { newPass, linksWithPass, sealPass, openPass, isOver, passHash, readPassHash, askHash, readAskHash, sealMessage, MAX_MESSAGE, toBase64Url, fromBase64Url } from "../../public/scripts/passes.js";
import { pushEndpoint, pushBody, pushPublicKey } from "../services/push.js";
import { passFileName, passIdOf, isContactFile } from "../../public/scripts/files.js";
import app from "../app.js";

const CONTACT_REQUESTS_KEY = execFileSync(process.execPath, ["private/tools/new-contact-requests-key.mjs"], { encoding: "utf8" });

test("a pass opens with its key only, and the link has both parts", async () => {
  const pass = newPass();
  const file = await sealPass(pass.key, { until: null, values: { phone: { phone: "+1 555 0100" } } });
  assert.ok(!file.includes("555"));
  assert.equal((await openPass(pass.key, file)).values.phone.phone, "+1 555 0100");
  assert.equal(await openPass(newPass().key, file), null);
  assert.equal(await openPass(pass.key, "nonsense"), null);
  assert.deepEqual(readPassHash(passHash(pass)), pass);
  assert.equal(readPassHash("#work"), null);
  assert.equal(passIdOf(passFileName(pass.id)), pass.id);
  assert.ok(isContactFile(passFileName(pass.id)) && !isContactFile("resume.json"));
});

test("the portfolio link in a PDF gets the pass, and prints as before", () => {
  const pass = newPass();
  const html = `<style>a[href]:after{content:" (" attr(href) ")"}</style><a class="x" href="https://site.example/me#old">me</a> <a href="mailto:a@b.c">a</a><p>href="https://site.example/me"</p>`;
  const out = linksWithPass(html, (u) => u.startsWith("https://site.example/me"), pass);
  assert.match(out, new RegExp(`<a class="x" data-href="https://site\\.example/me#old" href="https://site\\.example/me${passHash(pass)}">me</a>`));
  assert.ok(out.includes('href="mailto:a@b.c"') && out.includes("attr(data-href)") && !out.includes("attr(href)"));
  assert.equal(out.split(pass.key).length, 2, "nowhere else");
  assert.equal(linksWithPass(html, () => false, pass), html);
});

test("a pass ends on time, and one that can't be understood has ended", () => {
  assert.equal(isOver(null), false);
  assert.equal(isOver("2026-01-01T00:00:00Z", Date.parse("2025-12-31")), false);
  assert.equal(isOver("2026-01-01T00:00:00Z", Date.parse("2026-01-02")), true);
  assert.equal(isOver("soon"), true);
});

/** What a browser does with a push message (RFC 8291), the other way around. */
async function readMessage(device, auth, body) {
  const enc = new TextEncoder();
  const hkdf = async (salt, secret, info, n) => new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]), n * 8));
  const salt = body.slice(0, 16);
  const from = body.slice(21, 21 + body[20]);
  const own = new Uint8Array(await crypto.subtle.exportKey("raw", device.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: await crypto.subtle.importKey("raw", from, { name: "ECDH", namedCurve: "P-256" }, false, []) }, device.privateKey, 256));
  const secret = await hkdf(auth, shared, Uint8Array.from([...enc.encode("WebPush: info\0"), ...own, ...from]), 32);
  const key = await crypto.subtle.importKey("raw", await hkdf(salt, secret, enc.encode("Content-Encoding: aes128gcm\0"), 16), "AES-GCM", false, ["decrypt"]);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: await hkdf(salt, secret, enc.encode("Content-Encoding: nonce\0"), 12) }, key, body.slice(21 + body[20])));
  return new TextDecoder().decode(plain.slice(0, plain.lastIndexOf(2)));
}
const newDevice = async () => {
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { pair, auth, keys: { p256dh: toBase64Url(await crypto.subtle.exportKey("raw", pair.publicKey)), auth: toBase64Url(auth) } };
};

test("only the owner's device can read a request, and it fits a push message", async () => {
  const d = await newDevice();
  const long = "é".repeat(MAX_MESSAGE / 2);
  const body = await sealMessage(d.keys, long);
  assert.ok(body.length <= 4096);
  assert.equal(await readMessage(d.pair, d.auth, body), long);
  await assert.rejects(readMessage((await newDevice()).pair, d.auth, body));
  await assert.rejects(sealMessage(d.keys, `${long}é`), /too long/);
});

test("only real push services are called", () => {
  for (const ok of ["https://fcm.googleapis.com/fcm/send/x", "https://web.push.apple.com/x", "https://wns2-pn1p.notify.windows.com/w/?token=x", "https://updates.push.services.mozilla.com/wpush/v2/x"]) assert.ok(pushEndpoint(ok), ok);
  for (const no of ["http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.com/x", "https://fcm.googleapis.com:8443/x", "https://a@fcm.googleapis.com/x", "https://127.0.0.1/", "https://notify.windows.com.evil/x", "", null]) assert.equal(pushEndpoint(no), null, String(no));
  assert.equal(pushBody("AAAA"), null);
  assert.equal(pushBody(toBase64Url(new Uint8Array(5000))), null);
  assert.equal(pushPublicKey({}), "");
  assert.equal(pushPublicKey({ CONTACT_REQUESTS_KEY: "{}" }), "");
});

test("/api/ask signs and forwards the message as it is, and refuses the rest", async (t) => {
  const d = await newDevice();
  const body = toBase64Url(await sealMessage(d.keys, "hello"));
  const sent = [];
  let answer = 201;
  t.mock.method(globalThis, "fetch", async (url, o) => (sent.push({ url, ...o }), new Response(null, { status: answer })));
  const ask = (data, headers = { "Sec-Fetch-Site": "same-origin" }, env = { CONTACT_REQUESTS_KEY }) =>
    app.fetch(new Request("https://site.example/api/ask", { method: "POST", headers, body: typeof data === "string" ? data : JSON.stringify(data) }), env, { waitUntil() {} });
  const good = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", body };

  assert.deepEqual(await (await ask(good)).json(), { status: "sent" });
  assert.equal(await readMessage(d.pair, d.auth, new Uint8Array(sent[0].body)), "hello");
  // the signature is this site's, for that service only, and short-lived
  const [, head, claims, signature, pub] = sent[0].headers.Authorization.match(/^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/);
  assert.equal(pub, pushPublicKey({ CONTACT_REQUESTS_KEY }));
  const key = await crypto.subtle.importKey("raw", fromBase64Url(pub), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, fromBase64Url(signature), new TextEncoder().encode(`${head}.${claims}`)));
  const said = JSON.parse(new TextDecoder().decode(fromBase64Url(claims)));
  assert.equal(said.aud, "https://fcm.googleapis.com");
  assert.ok(said.exp * 1000 - Date.now() < 24 * 3600 * 1000);

  answer = 410;
  assert.deepEqual(await (await ask(good)).json(), { status: "gone" });
  sent.length = 0;
  assert.equal((await ask(good, { "Sec-Fetch-Site": "cross-site" })).status, 403);
  assert.equal((await ask({ ...good, endpoint: "https://evil.example/" })).status, 400);
  assert.equal((await ask("not json")).status, 400);
  assert.equal((await ask(good, undefined, {})).status, 503);
  assert.equal(sent.length, 0);
});

test("/api/ask: a flood is stopped, per visitor and per device", async (t) => {
  const d = await newDevice();
  const body = toBase64Url(await sealMessage(d.keys, "hello"));
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 201 }));
  const kept = new Map();
  const had = globalThis.caches;
  globalThis.caches = { default: { match: async (r) => kept.get(r.url)?.clone(), put: async (r, res) => void kept.set(r.url, res) } };
  t.after(() => (globalThis.caches = had));
  const ask = async (ip, device) => (await app.fetch(new Request("https://site.example/api/ask", { method: "POST", headers: { "Sec-Fetch-Site": "same-origin", "CF-Connecting-IP": ip }, body: JSON.stringify({ endpoint: `https://fcm.googleapis.com/${device}`, body }) }), { CONTACT_REQUESTS_KEY }, { waitUntil() {} })).status;
  for (let i = 0; i < 15; i++) assert.equal(await ask("192.0.2.1", `d${i}`), 200);
  assert.equal(await ask("192.0.2.1", "d99"), 429);
  for (let i = 0; i < 30; i++) assert.equal(await ask(`198.51.100.${i}`, "same"), 200);
  assert.equal(await ask("198.51.100.99", "same"), 429);
  assert.ok(![...kept.keys()].some((k) => k.includes("192.0.2.1")), "no address is kept");
});

test("service worker: keeps only a well-formed request, shortened", () => {
  const src = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
  const code = src.slice(src.indexOf("const clip ="), src.indexOf("function asksStore"));
  const read = vm.runInNewContext(`${code}; readAsk`);
  const event = (d) => ({ data: { json: () => (typeof d === "string" ? JSON.parse(d) : d) } });
  const good = { t: "ask", ...newPass(), want: ["phone", "password"], name: "N".repeat(500), email: 5, note: "hi", extra: "x" };
  const ask = read(event(good));
  assert.deepEqual([...ask.want], ["phone"]);
  assert.equal(ask.name.length, 80);
  assert.equal(ask.email, "");
  assert.ok(!("extra" in ask));
  for (const bad of ["{", { ...good, id: "../x" }, { ...good, key: "" }, { ...good, want: [] }, { ...good, t: "?" }, null]) assert.equal(read(event(bad)), null);
});

test("a request in an email: the link holds it whole, and a broken or made-up one opens nothing", () => {
  const ask = { ...newPass(), want: ["phone", "address"], name: "Zoë Ünal", email: "z@example.com", company: "Agency", to: "octotest" };
  const { at, note, ...read } = readAskHash(askHash(ask));
  assert.deepEqual(read, ask);
  assert.ok(Date.parse(at) && note === "");
  assert.equal(readAskHash(askHash({ ...ask, name: "x".repeat(500) })).name.length, 80);
  for (const bad of ["", "#ask=", "#ask=abc", askHash(ask).slice(0, -20), askHash({ ...ask, id: "../x" }), askHash({ ...ask, key: "short" }), askHash({ ...ask, want: ["password"] })]) assert.equal(readAskHash(bad), null, bad);
});
