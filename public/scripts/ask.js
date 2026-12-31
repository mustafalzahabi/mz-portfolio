// ============================================================================
// ASKING FOR A CONTACT DETAIL — the visitor's side of passes.js: the request
// form, and showing what a private link or an approval opens. Loaded only when
// one of these is needed (app.js).
//
// This browser keeps the passes it has in localStorage "mz-passes":
//   { "<gh|gd>:<id>": [{ id, key, want?, asked? }] }   asked: when, for a request
// ============================================================================

import { h, toast, copyText, formatDate } from "./utils.js";
import { readPublicFile } from "./data.js";
import { askLink, askEmail, CONTACT_NAMES, contactList } from "./contact.js";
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

const field = (label, input, hint = "") => h("label.ask-field", h("span", label), input, hint ? h("small.muted", hint) : null);

/**
 * The form behind "Phone on request". The request goes to the owner's devices,
 * or, when none takes them or they can't be reached, into an email to the owner.
 */
export function openAsk(data, basics, key) {
  const { source, contact } = data;
  const name = basics.name || "the owner";
  const waiting = mine(source).find((p) => p.asked && !p.seen && p.want?.includes(key));
  const page = location.href.split(/[?#]/)[0];
  const write = askLink(basics, key, page);
  let byEmail = !contact?.inbox?.length;
  const who = h("input.input", { type: "text", name: "name", autocomplete: "name", required: true, maxlength: 80 });
  const email = h("input.input", { type: "email", name: "email", autocomplete: "email", required: true, maxlength: 120 });
  const company = h("input.input", { type: "text", name: "organization", autocomplete: "organization", maxlength: 80 });
  const note = h("textarea.input", { name: "note", rows: "3", maxlength: 600 });
  const trap = h("input", { type: "text", name: "website", tabindex: "-1", autocomplete: "off", "aria-hidden": "true" }); // people don't see it; programs fill it in
  const picks = basics.onRequest.map((k) => [k, h("input", { type: "checkbox", checked: k === key ? true : null })]);
  const send = h("button.btn.btn-primary", { type: "submit" });
  const label = () => (send.textContent = byEmail ? "Write the email" : "Send request");
  label();
  const error = h("p.ask-error", { role: "alert" });
  const dialog = h("dialog.ed-dialog.ask-dialog", { "aria-labelledby": "ask-title" },
    h("form", { method: "dialog", novalidate: true, onsubmit: (e) => { e.preventDefault(); submit(); } },
      h("h2", { id: "ask-title" }, `Ask ${name} for ${picks.length > 1 ? "contact details" : `their ${CONTACT_NAMES[key]}`}`),
      waiting ? h("p.muted", `You asked on ${formatDate(waiting.asked.slice(0, 10), undefined, { long: true })} and there's no answer yet. You can ask again.`) : null,
      picks.length > 1 ? h("fieldset.ask-picks", h("legend", "What you need"), picks.map(([k, box]) => h("label", box, CONTACT_NAMES[k].replace(/^./, (c) => c.toUpperCase())))) : null,
      field("Your name", who),
      field("Your email", email, `So ${name} can answer you there too.`),
      field("Company (optional)", company),
      field("What it's about (optional)", note),
      h("div.ask-trap", trap),
      error,
      byEmail ? h("p.muted", `This opens your email app with the request written for you. ${name} can approve it from the email, and this site keeps nothing.`)
        : h("p.muted", `Only ${name} can read this. It goes encrypted to their device, and this site keeps nothing.`, write ? [" You can also ", h("a", { href: write.href }, write.by === "email" ? "write an email" : `ask on ${write.by}`), "."] : null),
      h("div.ed-row", h("button.btn.btn-ghost", { type: "button", onclick: () => dialog.close() }, "Cancel"), send)));

  const fail = (message, input = null) => {
    error.textContent = message;
    input?.setAttribute("aria-invalid", "true");
    input?.focus();
  };
  async function submit() {
    error.textContent = "";
    for (const i of [who, email]) i.removeAttribute("aria-invalid");
    const want = picks.filter(([, box]) => box.checked).map(([k]) => k);
    if (!want.length) return fail("Choose what you need.");
    if (!who.value.trim()) return fail("Add your name, so they know who is asking.", who);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) return fail("That doesn't look like an email address.", email);
    if (trap.value) return dialog.close();
    const pass = newPass();
    const request = { ...pass, want, name: who.value.trim(), email: email.value.trim(), company: company.value.trim(), note: note.value.trim(), to: source.id };
    const remember = () => keep(source, [...mine(source), { ...pass, want, asked: new Date().toISOString() }]);
    if (byEmail) {
      remember();
      return showEmail(askEmail(basics, request, page, `${location.origin}/?requests${askHash(request)}`));
    }
    send.disabled = true;
    send.textContent = "Sending…";
    try {
      await deliver(contact, JSON.stringify({ t: "ask", ...request }), name);
      remember();
      dialog.close();
      toast(`Sent to ${name}. If they say yes, it shows on this page, in this browser.`);
    } catch (e) {
      byEmail = Boolean(basics.email);
      fail(byEmail ? `Your request couldn't reach ${name}'s device. You can send it as an email instead.` : e.message);
    }
    send.disabled = false;
    label();
  }
  /** Not every browser has an email app behind it, so the text can be copied too. */
  function showEmail({ to, subject, body }) {
    const href = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    dialog.querySelector("form").replaceChildren(
      h("h2", { id: "ask-title" }, "Now send the email"),
      h("p", `Your email app opens with the request. Send it as it is. When ${name} approves, it shows on this page, in this browser.`),
      h("p.muted", `Nothing opened? Copy the text and send it to ${to} yourself.`),
      h("div.ed-row",
        h("button.btn.btn-ghost", { type: "button", onclick: async () => toast((await copyText(`${to}\n${subject}\n\n${body}`)) ? "Copied, with the address on top." : "Couldn't copy") }, "Copy the text"),
        h("button.btn.btn-primary", { type: "button", onclick: () => dialog.close() }, "Done")));
    location.href = href;
  }
  dialog.addEventListener("click", (e) => e.target === dialog && dialog.close());
  dialog.addEventListener("close", () => dialog.remove());
  document.body.appendChild(dialog);
  dialog.showModal();
  who.focus();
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
