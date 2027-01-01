// ============================================================================
// ASKING FOR A CONTACT DETAIL — the visitor's side of passes.js: the request
// form, and showing what a private link opens. Loaded only when one of these is
// needed (app.js). A request is answered with a private link, sent by email.
//
// This browser keeps the passes it has in localStorage "mz-passes":
//   { "<gh|gd>:<id>": [{ id, key, want?, asked? }] }   asked: when, for a request;
//   those approved before requests were answered by email open like a link
// ============================================================================

import { h, toast, formatDate } from "./utils.js";
import { readPublicFile } from "./data.js";
import { askEmail, isEmail, CONTACT_NAMES, contactList } from "./contact.js";
import { emailDialog } from "./email-dialog.js";
import { newPass, askHash, openPass, readPassHash, sealMessage, toBase64Url, isOver } from "./passes.js";

const KEY = "mz-passes";
const whose = (source) => `${source.type}:${String(source.id).toLowerCase()}`;
const readAll = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "{}") || {};
  } catch {
    return {};
  }
};
function keep(source, list) {
  try {
    const all = readAll();
    if (list.length) all[whose(source)] = list.slice(-10);
    else delete all[whose(source)];
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* storage blocked: the link still works while the page is open */
  }
}
const mine = (source) => readAll()[whose(source)] || [];

/**
 * What this visitor may see of a portfolio. A private link in the address is
 * taken in first, then out of the address, so sharing the page doesn't share it.
 * @param {object} data as from collectPortfolioData()
 * @returns {Promise<object>} as contactValues() in contact.js
 */
export async function passValues(data) {
  const { source, contact } = data;
  const name = data.resume?.basics?.name || "This person";
  const link = readPassHash(location.hash);
  let list = mine(source);
  if (link) {
    list = [...list.filter((p) => p.id !== link.id), link];
    history.replaceState(history.state, "", location.pathname + location.search);
  }
  const values = {};
  const left = [];
  let said = "";
  for (const pass of list) {
    const ref = contact?.passes?.[pass.id];
    const text = ref ? await readPublicFile(ref) : null;
    const found = text ? await openPass(pass.key, text) : null;
    if (found && !isOver(found.until)) {
      for (const [k, v] of Object.entries(found.values || {})) values[k] = { ...values[k], ...v };
      left.push({ ...pass, seen: true });
      const what = contactList(Object.keys(CONTACT_NAMES).filter((k) => found.values?.[k]));
      if (what && !pass.seen) said = `You can see ${name}'s ${what}${found.until ? ` until ${formatDate(found.until.slice(0, 10), undefined, { long: true })}` : ""}, in this browser.`;
    } else if (found || pass === link) {
      if (pass === link) said = "This private link has ended, or was made a moment ago. If it's new, open it again in a minute.";
      // ended: forgotten here too
    } else if (pass.seen && !ref) {
      /* taken back by its owner */
    } else if (pass.seen || Date.now() - Date.parse(pass.asked) < 90 * 24 * 60 * 60 * 1000) left.push(pass); // not answered yet, or offline
  }
  keep(source, left);
  if (said) setTimeout(() => toast(said), 400);
  return values;
}

/** Any private link in the address, or a pass kept here for this portfolio? */
export const mayHavePass = (data) => mine(data.source).length > 0 || Boolean(readPassHash(location.hash));

/**
 * Behind "Phone on request". Nobody fills in a long form for a number, so this
 * asks for one thing, an email address: it says who is asking, and the answer
 * goes there. When requests come by email there's nothing to fill in at all: the
 * message is sent from the visitor's own address.
 */
export function openAsk(data, basics, key) {
  const { source, contact } = data;
  const name = basics.name || "the owner";
  const title = `Ask ${name} for their ${CONTACT_NAMES[key]}`;
  const page = location.href.split(/[?#]/)[0];
  // the key isn't used to answer any more, but an owner's device that still runs an older version needs one
  const request = { ...newPass(), want: [key], to: source.id };
  const remember = () => keep(source, [...mine(source).filter((p) => p.id !== request.id), { id: request.id, key: request.key, want: [key], asked: new Date().toISOString() }]);
  const byEmail = (text) => emailDialog({ title, text, email: askEmail(basics, request, page, `${location.origin}/?requests${askHash(request)}`), onTaken: remember });
  if (!contact?.inbox?.length) return byEmail(`The message is written for you: just send it. ${name} sees your address and can answer there.`);

  const waiting = mine(source).find((p) => p.asked && !p.seen && p.want?.includes(key));
  const email = h("input.input", { type: "email", name: "email", autocomplete: "email", required: true, maxlength: 80 });
  const note = h("textarea.input", { name: "note", rows: "3", maxlength: 600, "aria-label": "Your note" });
  note.hidden = true;
  const addNote = h("button.btn.btn-ghost.ed-small.ask-more", { type: "button", onclick: () => {
    addNote.remove();
    note.hidden = false;
    note.focus();
  } }, "Add a note");
  const trap = h("input", { type: "text", name: "website", tabindex: "-1", autocomplete: "off", "aria-hidden": "true" }); // people don't see it; programs fill it in
  const send = h("button.btn.btn-primary", { type: "submit" }, "Send");
  const error = h("p.ask-error", { role: "alert" });
  const dialog = h("dialog.ed-dialog.ask-dialog", { "aria-labelledby": "ask-title" },
    h("form", { method: "dialog", novalidate: true, onsubmit: (e) => { e.preventDefault(); submit(); } },
      h("h2", { id: "ask-title" }, title),
      waiting ? h("p.muted", `You already asked on ${formatDate(waiting.asked.slice(0, 10), undefined, { long: true })}. You can ask again.`) : null,
      h("label.ask-field", h("span", "Your email"), email, h("small.muted", `${name} answers there. Nobody else sees it, and this site keeps nothing.`)),
      addNote, note,
      h("div.ask-trap", trap),
      error,
      h("div.ed-row", h("button.btn.btn-ghost", { type: "button", onclick: () => dialog.close() }, "Cancel"), send)));

  async function submit() {
    error.textContent = "";
    email.removeAttribute("aria-invalid");
    const address = email.value.trim();
    if (!isEmail(address)) {
      error.textContent = "That doesn't look like an email address.";
      email.setAttribute("aria-invalid", "true");
      return email.focus();
    }
    if (trap.value) return dialog.close();
    send.disabled = true;
    send.textContent = "Sending…";
    try {
      await deliver(contact, JSON.stringify({ t: "ask", ...request, name: address, email: address, note: note.value.trim() }), name);
      remember();
      dialog.close();
      toast(`Sent. ${name} can answer you at ${address}.`);
    } catch (e) {
      if (basics.email) {
        dialog.close();
        return byEmail(`Your request couldn't reach ${name}'s device, so send it as an email. The message is written for you.`);
      }
      error.textContent = e.message;
    }
    send.disabled = false;
    send.textContent = "Send";
  }
  dialog.addEventListener("click", (e) => e.target === dialog && dialog.close());
  dialog.addEventListener("close", () => dialog.remove());
  document.body.appendChild(dialog);
  dialog.showModal();
  email.focus();
}

/** Sends to each of the owner's devices; one that got it is enough. */
async function deliver(contact, message, name) {
  const lists = await Promise.all((contact?.inbox || []).map(readPublicFile));
  const devices = lists.flatMap((text) => {
    try {
      return JSON.parse(text)?.devices || [];
    } catch {
      return [];
    }
  });
  const unique = [...new Map(devices.filter((d) => d?.endpoint && d.keys).map((d) => [d.endpoint, d])).values()].slice(0, 6);
  const results = await Promise.all(unique.map(async (d) => {
    try {
      const res = await fetch("/api/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: d.endpoint, body: toBase64Url(await sealMessage(d.keys, message)) }) });
      const answer = await res.json();
      return answer.status || answer.error;
    } catch {
      return "failed";
    }
  }));
  if (results.includes("sent")) return;
  const limit = results.find((r) => /too many/i.test(r));
  throw new Error(limit || `Your request couldn't reach ${name} right now. Try again later.`);
}
