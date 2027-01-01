// ============================================================================
// CONTACT — contact details that aren't public. resume.json is open to anyone,
// so an email, phone number or street address can be "on request" instead: its
// value stays in the owner's private file (files.js, CONTACT_FILE), and the
// public resume only says that it's available:
//   meta["mz-portfolio-config"].contact.onRequest: ["phone", "address"]
// Someone's list is their choice, so an empty one is kept: "all public".
//
// splitContact() before saving, joinContact() after reading (storage.js), and
// splitContact() again before anything is shown to visitors (app.js).
// Pure functions: no DOM, no network.
// ============================================================================

import { configOf } from "./resume-file.js";

/** Each detail and where the JSON Resume standard keeps it, under basics. */
const FIELDS = {
  email: [["email"]],
  phone: [["phone"]],
  address: [["location", "address"], ["location", "postalCode"]],
};
export const CONTACT_KEYS = Object.keys(FIELDS);
export const CONTACT_NAMES = { email: "email address", phone: "phone number", address: "street address" };

/** ["phone number", "street address"] → "phone number and street address" */
export const contactList = (keys) => keys.map((k) => CONTACT_NAMES[k]).join(", ").replace(/, ([^,]*)$/, " and $1");

export const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s ?? "").trim());

const isObject = (v) => v && typeof v === "object" && !Array.isArray(v);
const filled = (v) => (typeof v === "string" ? v.trim() !== "" : typeof v === "number");

/** The details a resume marks "on request". */
export function onRequestOf(resume) {
  const list = configOf(resume)?.contact?.onRequest;
  return Array.isArray(list) ? CONTACT_KEYS.filter((k) => list.includes(k)) : [];
}

/** True once the owner has said who sees their details (an empty list is an answer too). */
export const contactChosen = (resume) => Array.isArray(configOf(resume)?.contact?.onRequest);

/** The filled details among `keys`: { phone: { phone: "…" }, address: { address: "…", postalCode: "…" } } */
export function contactValues(resume, keys = CONTACT_KEYS) {
  const out = {};
  for (const key of keys) {
    for (const path of FIELDS[key]) {
      const v = path.reduce((o, k) => (isObject(o) ? o[k] : undefined), resume?.basics);
      if (filled(v)) (out[key] ||= {})[path.at(-1)] = v;
    }
  }
  return out;
}

/**
 * The resume as anyone may have it, and what was taken out of it.
 * @returns {{ resume: object, values: object }} values: as contactValues()
 */
export function splitContact(full) {
  const keys = onRequestOf(full);
  if (!keys.length) return { resume: full, values: {} };
  const resume = structuredClone(full);
  const values = contactValues(resume, keys);
  const basics = resume.basics;
  if (isObject(basics)) {
    for (const key of keys) {
      for (const path of FIELDS[key]) {
        const parent = path.length > 1 ? basics[path[0]] : basics;
        if (isObject(parent)) delete parent[path.at(-1)];
      }
    }
    if (isObject(basics.location) && !Object.keys(basics.location).length) delete basics.location;
  }
  return { resume, values };
}

/** Puts private values back where the resume marks them and has none. Changes and returns the resume. */
export function joinContact(resume, values) {
  for (const key of onRequestOf(resume)) {
    for (const path of FIELDS[key]) {
      const v = values?.[key]?.[path.at(-1)];
      if (!filled(v)) continue;
      if (!isObject(resume.basics)) resume.basics = {};
      let parent = resume.basics;
      if (path.length > 1) {
        if (!isObject(parent[path[0]])) parent[path[0]] = {};
        parent = parent[path[0]];
      }
      if (!filled(parent[path.at(-1)])) parent[path.at(-1)] = v;
    }
  }
  return resume;
}

/**
 * How a visitor asks for a detail: an email already written, or else the
 * owner's LinkedIn or another profile. null when nothing public is left.
 * @param {object} b the view model's basics  @param {string} page this portfolio's address
 */
export function askLink(b, key, page = "") {
  const what = CONTACT_NAMES[key];
  if (b.email) {
    const body = `Hello ${b.name},\n\nI saw your portfolio${page ? ` (${page})` : ""} and would like to have your ${what}.\n\n`;
    return { href: `mailto:${b.email}?subject=${encodeURIComponent(`Your ${what}`)}&body=${encodeURIComponent(body)}`, by: "email" };
  }
  const profiles = b.profiles || [];
  const p = profiles.find((x) => /linkedin/i.test(x.network)) || profiles.find((x) => x.url && !/github|gitlab|website/i.test(x.network));
  return p ? { href: p.url, by: p.network } : null;
}

/** The email a request is sent in when no device takes it: `link` opens it in the owner's app (askHash in passes.js). */
export function askEmail(b, { want }, page, link) {
  const what = contactList(want);
  return {
    to: b.email,
    subject: `Your ${what}`,
    body: `Hello ${b.name},\n\nI saw your portfolio (${page}) and would like to have your ${what}.\n\nYou can just reply with it, or open this link to approve and send me a private link:\n${link}\n\n`,
  };
}

/** The email that takes a private link to someone. @param {{ name, email, want, until }} pass  @param {string} from the owner's name */
export function passEmail(pass, link, from = "", until = "") {
  const what = contactList(pass.want);
  const hello = pass.name && !pass.name.includes("@") ? `Hello ${pass.name},` : "Hello,";
  return {
    to: pass.email,
    subject: `My ${what}`,
    body: `${hello}\n\nYou can see my ${what} here:\n${link}\n${until ? `\nThe link works until ${until}.\n` : ""}${from ? `\n${from}\n` : ""}`,
  };
}
