// ============================================================================
// WHO MAY SEE THE OWNER'S CONTACT DETAILS — the owner's side of passes.js:
// private links, and requests to approve or decline. The window for it is
// views/contact-access.js.
//
//   A pass     a public, encrypted file; its key and who it's for are kept in the
//              private file (storage.js, readPasses)
//   A request  arrives on each device that switched requests on, through its
//              browser's push service, and stays on that device until answered.
//              Approving makes a new pass, whose link the owner emails to the
//              address that asked: whoever can't read that inbox gets nothing.
//   The PDF    the owner's printed resume can have a pass in its portfolio link,
//              the same for everyone. It never shows more than the PDF does, and
//              ends by itself unless new PDFs are made.
// ============================================================================

import { storage, isMine, myPortfolioPath, signInToBoth, readPasses, writePasses, writeContactFiles, readInbox } from "./storage.js";
import { getResumeFilename } from "./data.js";
import { contactValues, onRequestOf } from "./contact.js";
import { INBOX_FILE, passFileName } from "./files.js";
import { newPass, sealPass, passHash, isOver, fromBase64Url } from "./passes.js";
import { listAsks, removeAsk } from "./asks-store.js";

const DEVICE_KEY = "mz-push-device"; // { id, endpoint } of this browser, while requests are on here
const DAY = 24 * 60 * 60 * 1000;

const pushKey = () => document.querySelector('meta[name="mz-push-key"]')?.content || "";
const readDevice = () => {
  try {
    return JSON.parse(localStorage.getItem(DEVICE_KEY) || "null");
  } catch {
    return null;
  }
};

/**
 * Contact requests as notifications on this device: "on", "off", "blocked", "install" (iPhone: from the
 * Home Screen only), "unsupported" by this browser, or "unset" on this site. Except for "on", they come by email.
 */
export function requestsHere() {
  if (!pushKey()) return "unset";
  if (!("serviceWorker" in navigator)) return "unsupported";
  if (!("PushManager" in window) || !("Notification" in window)) return /iPhone|iPad|iPod/.test(navigator.userAgent) ? "install" : "unsupported";
  if (Notification.permission === "denied") return "blocked";
  return readDevice() && Notification.permission === "granted" ? "on" : "off";
}

/** Everything the window shows. Also drops passes that have ended. */
export async function loadAccess() {
  const [found, stored, asks, devices] = await Promise.all([storage().findResume(getResumeFilename()), readPasses(), listAsks(), readInbox().catch(() => [])]);
  const over = stored.passes.filter((p) => isOver(p.until));
  if (over.length) {
    stored.passes = stored.passes.filter((p) => !isOver(p.until));
    // not possible now (offline, signed out of one account): they stay on the saved list, and it's tried next time
    await writeContactFiles(Object.fromEntries(over.map((p) => [passFileName(p.id), null]))).then(() => writePasses(stored)).catch(() => {});
  }
  // answered on another device
  const answered = new Set([...stored.passes.map((p) => p.id), ...stored.declined]);
  await Promise.all(asks.filter((a) => answered.has(a.id)).map((a) => removeAsk(a.id)));
  const hidden = found ? onRequestOf(found.resume) || [] : [];
  const values = found ? contactValues(found.resume, hidden) : {};
  return {
    published: Boolean(found),
    name: found?.resume.basics?.name || "",
    values,
    passes: stored.passes,
    asks: asks.filter((a) => !answered.has(a.id)).map((a) => ({ ...a, elsewhere: !isMine(a.to) })),
    publicEmail: hidden.includes("email") ? "" : found?.resume.basics?.email || "",
    otherDevice: devices.some((d) => d.id !== readDevice()?.id),
  };
}

/** The link that opens a pass. */
export const passLink = (pass) => `${location.origin}${myPortfolioPath()}${passHash(pass)}`;

/**
 * Lets someone see details. The list is saved first: a pass must never exist
 * that its owner can't see and end.
 * @param {{ name, email?, want: string[], days: number|null, ask?: string, use?: "resume", again?: object }} o
 *   ask: the request it answers · again: the pass it renews, which keeps its link
 */
export async function givePass(o, values) {
  const open = Object.fromEntries(o.want.filter((k) => values[k]).map((k) => [k, values[k]]));
  if (!Object.keys(open).length) throw new Error("None of those details is on request any more.");
  const { id, key } = o.again || newPass();
  const pass = { id, key, name: o.name, email: o.email || "", want: Object.keys(open), asked: Boolean(o.ask), ...(o.use && { use: o.use, values: open }), created: new Date().toISOString(), until: o.days ? new Date(Date.now() + o.days * DAY).toISOString() : null };
  const file = await sealPass(key, { until: pass.until, values: open });
  const stored = await readPasses();
  // an answered request is on the same list as a declined one: the owner's other devices take it away
  await writePasses({ declined: o.ask ? [...stored.declined, o.ask].slice(-200) : stored.declined, passes: [...stored.passes.filter((p) => p.id !== id), pass] });
  try {
    await writeContactFiles({ [passFileName(id)]: file });
  } catch (e) {
    await writePasses(stored).catch(() => null);
    throw e;
  }
  return pass;
}

export async function endPass(id) {
  await signInToBoth();
  await writeContactFiles({ [passFileName(id)]: null });
  const stored = await readPasses();
  await writePasses({ ...stored, passes: stored.passes.filter((p) => p.id !== id) });
}

export async function approve(ask, days, values) {
  const pass = await givePass({ name: ask.name, email: ask.email, want: ask.want, ask: ask.id, days }, values);
  await removeAsk(ask.id);
  return pass;
}

/** The visitor isn't told; it goes from the owner's other devices too. */
export async function decline(ask) {
  const stored = await readPasses();
  await writePasses({ ...stored, declined: [...stored.declined, ask.id].slice(-200) });
  await removeAsk(ask.id);
}

// ---------- the pass in the owner's own PDF ----------

const PDF_DAYS = 90;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export const resumePass = async () => (await readPasses()).passes.filter((p) => p.use === "resume" && !isOver(p.until)).at(-1) || null;

/**
 * For a PDF being made now: starts the 90 days again. With other details than
 * before it's a new link and the old one ends, so an old PDF never shows a new number.
 * @param {object} values as contactValues(), of the details on request that the PDF has
 */
export async function renewResumePass(values, pass) {
  const keep = pass && same(pass.values, values);
  if (keep && Date.parse(pass.until) - Date.now() > (PDF_DAYS - 1) * DAY) return pass;
  if (pass && !keep) await signInToBoth(); // the old link has to go
  const next = await givePass({ name: "Your resume PDF", use: "resume", want: Object.keys(values), days: PDF_DAYS, again: keep ? pass : null }, values);
  if (pass && !keep) await endPass(pass.id);
  return next;
}

/** After publishing: people who may see a detail see its new value. PDFs made before it don't (renewResumePass). */
export async function refreshPasses(resume) {
  const values = contactValues(resume);
  const old = await resumePass();
  const shown = old && Object.fromEntries(old.want.filter((k) => values[k]).map((k) => [k, values[k]]));
  if (old && !same(old.values, shown)) await (Object.keys(shown).length ? renewResumePass(shown, old) : endPass(old.id));
  const { passes } = await readPasses();
  const files = await Promise.all(passes.filter((p) => p.use !== "resume" && !isOver(p.until)).map(async (p) =>
    [passFileName(p.id), await sealPass(p.key, { until: p.until, values: Object.fromEntries(p.want.filter((k) => values[k]).map((k) => [k, values[k]])) })]));
  if (files.length) await writeContactFiles(Object.fromEntries(files));
}

// ============================================================================
// REQUESTS ON THIS DEVICE
// ============================================================================

const inboxFile = (devices) => ({ [INBOX_FILE]: devices.length ? `${JSON.stringify({ v: 1, devices }, null, 2)}\n` : null });

/** Some browser promises never answer. @param {string} message what to say then */
const within = (seconds, promise, message) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error(message)), seconds * 1000))]);

async function registration() {
  if (!(await navigator.serviceWorker.getRegistration())) await navigator.serviceWorker.register("/sw.js");
  // "ready" never answers when the app couldn't be saved in this browser
  return within(30, navigator.serviceWorker.ready, "The app couldn't get ready on this device. Reload the page, then try again.");
}

/** This browser's push address, as published. */
async function subscribeHere() {
  const reg = await registration();
  const options = { userVisibleOnly: true, applicationServerKey: fromBase64Url(pushKey()) };
  const noService = "Your browser couldn't connect to its notification service. Check your connection, then try again. Some browsers, like Brave, have it switched off in their settings.";
  let sub;
  try {
    sub = await within(120, reg.pushManager.subscribe(options), noService); // a browser's first time takes half a minute or more
  } catch (e) {
    if (e.name !== "InvalidStateError") throw new Error(noService);
    // made with an older key of this site
    await (await reg.pushManager.getSubscription())?.unsubscribe();
    sub = await reg.pushManager.subscribe(options);
  }
  const { endpoint, keys } = sub.toJSON();
  return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

/** Call from a click: the browser asks for permission. */
export async function switchOn() {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Notifications weren't allowed, so requests can't reach this device.");
  await addThisDevice();
}

async function addThisDevice() {
  const here = await subscribeHere();
  const device = { id: readDevice()?.id || newPass().id.slice(0, 8), ...here };
  const others = (await readInbox()).filter((d) => d.id !== device.id && d.endpoint !== device.endpoint);
  await writeContactFiles(inboxFile([...others, device].slice(-6)));
  localStorage.setItem(DEVICE_KEY, JSON.stringify({ id: device.id, endpoint: device.endpoint }));
}

export async function switchOff() {
  await signInToBoth();
  const device = readDevice();
  const devices = await readInbox();
  await writeContactFiles(inboxFile(devices.filter((d) => d.id !== device?.id)));
  localStorage.removeItem(DEVICE_KEY);
  await (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription())?.unsubscribe();
}

/** Browsers change a push address now and then: publish the new one. Quiet, and only when it changed. */
export async function keepReachable() {
  const device = readDevice();
  if (!device || requestsHere() !== "on") return;
  const sub = await (await registration()).pushManager.getSubscription();
  if (sub?.endpoint !== device.endpoint) await addThisDevice();
}
