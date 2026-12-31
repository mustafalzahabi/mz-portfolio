// ============================================================================
// WHO MAY SEE THE OWNER'S CONTACT DETAILS — the owner's side of passes.js:
// private links, and requests to approve or decline. The window for it is
// views/contact-access.js.
//
//   A pass     a public, encrypted file; its key and who it's for are kept in the
//              private file (storage.js, readPasses)
//   A request  arrives on each device that switched requests on, through its
//              browser's push service, and stays on that device until answered.
//              Approving makes a pass with the id and key the visitor chose, so
//              the page in their browser finds it.
// ============================================================================

import { storage, isMine, myPortfolioPath, readPasses, writePasses, writeContactFiles, readInbox } from "./storage.js";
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
 * @param {{ id?, key?, name, email?, want: string[], days: number|null, asked?: boolean }} o
 */
export async function givePass(o, values) {
  const open = Object.fromEntries(o.want.filter((k) => values[k]).map((k) => [k, values[k]]));
  if (!Object.keys(open).length) throw new Error("None of those details is on request any more.");
  const { id, key } = o.id ? o : newPass();
  const pass = { id, key, name: o.name, email: o.email || "", want: Object.keys(open), asked: Boolean(o.asked), created: new Date().toISOString(), until: o.days ? new Date(Date.now() + o.days * DAY).toISOString() : null };
  const file = await sealPass(key, { until: pass.until, values: open });
  const stored = await readPasses();
  await writePasses({ ...stored, passes: [...stored.passes.filter((p) => p.id !== id), pass] });
  try {
    await writeContactFiles({ [passFileName(id)]: file });
  } catch (e) {
    await writePasses(stored).catch(() => null);
    throw e;
  }
  return pass;
}

export async function endPass(id) {
  await writeContactFiles({ [passFileName(id)]: null });
  const stored = await readPasses();
  await writePasses({ ...stored, passes: stored.passes.filter((p) => p.id !== id) });
}

export async function approve(ask, days, values) {
  const pass = await givePass({ ...ask, asked: true, days }, values);
  await removeAsk(ask.id);
  return pass;
}

/** The visitor isn't told; it goes from the owner's other devices too. */
export async function decline(ask) {
  const stored = await readPasses();
  await writePasses({ ...stored, declined: [...stored.declined, ask.id].slice(-200) });
  await removeAsk(ask.id);
}

/** After publishing: people who may see a detail see its new value. */
export async function refreshPasses(resume) {
  const { passes } = await readPasses();
  const values = contactValues(resume);
  const files = await Promise.all(passes.filter((p) => !isOver(p.until)).map(async (p) =>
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
