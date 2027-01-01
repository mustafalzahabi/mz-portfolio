// ============================================================================
// CONTACT DETAILS, in Account settings — who may see the ones that are on
// request: requests to answer, private links to send, and ending either. The
// work is in ../contact-access.js.
// ============================================================================

import { h, svgIcon, toast, copyText, ask as sure, formatDate } from "../utils.js";
import { ICONS } from "../icons.js";
import { settingRow, segmented } from "../edit/settings-ui.js";
import { CONTACT_KEYS, CONTACT_NAMES, contactList, isEmail, passEmail } from "../contact.js";
import { emailDialog } from "../email-dialog.js";
import { loadAccess, requestsHere, switchOn, switchOff, givePass, endPass, approve, decline, passLink } from "../contact-access.js";

const DAYS = [["7", "7 days"], ["30", "30 days"], ["90", "90 days"], ["", "Forever"]];
const FOREVER = "Forever isn't recommended: a link nobody remembers keeps working.";
const cap = (s) => s.replace(/^./, (c) => c.toUpperCase());
const day = (iso) => formatDate(iso.slice(0, 10), undefined, { long: true });

/** The email with someone's link, ready to send. */
const sendLink = (pass, from, title) => emailDialog({
  title,
  text: `They see nothing until you send it. It goes to ${pass.email}.`,
  email: passEmail(pass, passLink(pass), from, pass.until ? day(pass.until) : ""),
});

/** State lives as long as the window: { data, error, days, emails, link } */
export const newAccessState = () => ({ data: null, error: "", loading: false, days: {}, emails: {}, link: { name: "", want: null, days: "30" } });

/** @param {(label, onclick, kind?, icon?) => Element} button  @param {(fn, redraw) => Function} busy from account-settings.js */
export function contactGroup({ state, button, busy, redraw }) {
  const reload = async () => {
    try {
      state.data = await loadAccess();
      state.error = "";
    } catch (e) {
      state.error = e.message;
    }
  };
  if (!state.data && !state.loading && !state.error) {
    state.loading = true;
    reload().then(() => {
      state.loading = false;
      redraw();
    });
  }
  const run = (fn) => busy(async () => {
    await fn();
    await reload();
  }, redraw);
  const { data } = state;
  const wait = state.error ? h("p.ed-set-status", { dataset: { tone: "warn" } }, svgIcon(ICONS.alert), state.error) : h("p.muted", "Checking…");
  const keys = data ? CONTACT_KEYS.filter((k) => data.values[k]) : [];
  const nothing = data && !keys.length
    ? h("p.muted", data.published ? "None of your contact details is on request. While editing your portfolio, tap your email, phone number or location to change that." : "Publish your portfolio first.")
    : null;

  // ---------- requests ----------
  const here = requestsHere();
  // how a request arrives when this device doesn't get it: said plainly, not as something broken
  const without = !data ? "" : data.otherDevice ? `Another device of yours gets them${here === "on" ? " too" : ""}.`
    : data.publicEmail ? `${here === "on" ? "If you switch this off," : here === "off" ? "While this is off," : "On this device,"} requests come to the email on your portfolio (${data.publicEmail}), with a link that opens them here to approve.`
      : "There's no public email on your portfolio, so without a device visitors can only write to you on your profiles.";
  const askItem = (a) => {
    const days = state.days[a.id] ?? "30";
    // one that came as an email doesn't say from whom: the owner has the address in front of them
    const address = a.email ? null : h("input.input", { type: "email", "aria-label": "Their email address", maxlength: 120 });
    if (address) {
      address.value = state.emails[a.id] || "";
      address.addEventListener("input", () => (state.emails[a.id] = address.value));
    }
    return h("li.access-item",
      h("div.access-who", h("strong", a.email || a.name !== "Someone" ? a.name : "Someone who emailed you"), a.company ? `, ${a.company}` : "", h("span.muted", ` · ${day(a.at)}`)),
      h("p.muted", `Asks for your ${contactList(a.want)}.`, a.email && a.email !== a.name ? ` Email: ${a.email}` : ""),
      a.note ? h("p.access-note", a.note) : null,
      address ? settingRow("Their email address", address, "Copy it from the message they sent you. Your answer goes there.")
        : h("p.ed-hint", "Nobody checked this address. Your answer goes there, so only someone who reads that inbox gets it. If you aren't sure who it is, write to them first."),
      settingRow("For", segmented(DAYS, days, (v) => (state.days[a.id] = v), "How long they can see it"), FOREVER),
      a.elsewhere ? h("p.ed-hint", "This was sent to another portfolio than the one you're signed in to. Sign in to that one to approve it.") : null,
      h("div.ed-set-actions",
        a.elsewhere ? null : button("Approve", run(async () => {
          const email = (a.email || state.emails[a.id] || "").trim();
          if (!isEmail(email)) throw new Error("Add their email address first, so you can send them your answer.");
          const pass = await approve({ ...a, email, name: a.name === "Someone" ? email : a.name }, Number(state.days[a.id] ?? "30") || null, data.values);
          sendLink(pass, data.name, "Approved. Now send them the link");
        }), "primary", "check"),
        button("Decline", run(async () => {
          await decline(a);
          toast("Declined. They aren't told.");
        }))));
  };
  const requests = {
    name: "contact-requests",
    title: "Requests",
    desc: "Visitors ask on your portfolio with their email address. Approve here, and you get an email to send them with a private link. This site can't read a request and keeps nothing.",
    body: h("div.ed-set-body",
      here === "on" || here === "off"
        ? settingRow("Notifications on this device", segmented([["off", "Off"], ["on", "On"]], here, run(async () => {
            if (requestsHere() === "on") {
              await switchOff();
              return toast("Off. This device gets no more notifications.");
            }
            toast("Connecting. The first time can take a minute.");
            await switchOn();
            toast("On. Requests arrive here as notifications, even when the site is closed.");
          }), "Notifications on this device"), `Requests arrive here, even when the site is closed. ${data ? without : ""}`)
        : data ? h("p.muted", `${without}${here === "install" ? " To get notifications on an iPhone or iPad, add this site to your Home Screen (Share → Add to Home Screen) and open it from there."
            : here === "blocked" ? " To get notifications here, allow them for this site in your browser's settings." : ""}`) : null,
      data ? (data.asks.length ? h("ul.access-list", data.asks.map(askItem)) : here === "on" ? h("p.muted", "No requests waiting on this device.") : null) : wait),
  };

  // ---------- private links and approvals: both are passes ----------
  const { link } = state;
  link.want ||= keys.length ? keys : null;
  const nameInput = h("input.input", { type: "text", placeholder: "Name or company", "aria-label": "Who the link is for", maxlength: 80 });
  nameInput.value = link.name;
  nameInput.addEventListener("input", () => (link.name = nameInput.value));
  const picks = keys.length > 1 ? h("div.access-picks", keys.map((k) => {
    const box = h("input", { type: "checkbox", checked: link.want.includes(k) ? true : null });
    box.addEventListener("change", () => (link.want = keys.filter((x) => (x === k ? box.checked : link.want.includes(x)))));
    return h("label", box, cap(CONTACT_NAMES[k]));
  })) : null;
  const passItem = (p) => p.use === "resume" ? h("li.access-item",
    h("div.access-who", h("strong", p.name), h("span.muted", ` · last made ${day(p.created)}`)),
    h("p.muted", `Its link to your portfolio shows your ${contactList(p.want)} until ${day(p.until)}. Each PDF you make starts the 90 days again.`),
    h("div.ed-set-actions", button("End", run(async () => {
      if (!await sure("End the link in your PDF?", "PDFs you already sent open your normal page again, within a few minutes. To use it again, switch it on in the resume editor's Print tab and make a new PDF.", "End it")) return;
      await endPass(p.id);
      toast("Ended.");
    }), "ghost", "close"))) : h("li.access-item",
    h("div.access-who", h("strong", p.name), h("span.muted", ` · ${p.asked ? "asked, approved" : "link made"} ${day(p.created)}`)),
    h("p.muted", `Sees your ${contactList(p.want)}${p.until ? ` until ${day(p.until)}` : " forever"}.`),
    h("div.ed-set-actions",
      button("Copy link", async () => toast((await copyText(passLink(p))) ? "Copied. Whoever has this link can see it." : "Couldn't copy"), "ghost", "copy"),
      p.email ? button("Email it", () => sendLink(p, data.name, "Send them the link"), "ghost", "mail") : null,
      button("End", run(async () => {
        if (!await sure(`End access for ${p.name}?`, "The link stops working within a few minutes. What they already saw or saved can't be taken back.", "End access")) return;
        await endPass(p.id);
        toast("Ended.");
      }), "ghost", "close")));
  const links = {
    name: "contact-links",
    title: "Private links",
    desc: "For someone you want to give your details to. Whoever opens the link sees them on your portfolio and in your resume there. Approved requests are listed here too.",
    body: h("div.ed-set-body",
      !data ? wait : nothing || h("div.access-new",
        settingRow("Who it's for", nameInput, "Only you see this name."),
        picks ? settingRow("What they see", picks) : null,
        settingRow("For", segmented(DAYS, link.days, (v) => (link.days = v), "How long the link works"), FOREVER),
        h("div.ed-set-actions", button("Make a link", run(async () => {
          if (!link.name.trim()) throw new Error("Say who it's for, so you can tell your links apart.");
          if (!link.want?.length) throw new Error("Choose what they see.");
          const pass = await givePass({ name: link.name.trim(), want: link.want, days: Number(link.days) || null }, data.values);
          link.name = "";
          toast((await copyText(passLink(pass))) ? "Link made and copied." : "Link made: copy it below.");
        }), "primary", "link"))),
      data?.passes.length ? h("ul.access-list", data.passes.slice().reverse().map(passItem)) : null),
  };
  return { id: "contact", title: "Contact details", cards: [requests, links] };
}
