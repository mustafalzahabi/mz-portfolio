// ============================================================================
// AN EMAIL, READY TO SEND — opens the person's own email app with everything
// written. Not every browser has one behind it, so the text can be copied too.
// Used on both sides of a contact request: asking (ask.js) and answering
// (views/contact-access.js).
// ============================================================================

import { h, toast, copyText } from "./utils.js";

/**
 * @param {{ title: string, text: string, email: { to, subject, body }, onTaken?: () => void }} o
 *   onTaken: the email was opened or copied
 * @returns {HTMLElement[]} what goes in a dialog's form
 */
function parts({ title, text, email: { to, subject, body }, onTaken = () => {} }) {
  const close = (e) => e.target.closest("dialog").close();
  return [
    h("h2", { id: "email-title" }, title),
    h("p", text),
    h("p.muted", `Nothing opens? Copy the text and send it to ${to} yourself.`),
    h("div.ed-row",
      h("button.btn.btn-ghost", { type: "button", onclick: close }, "Close"),
      h("button.btn.btn-ghost", { type: "button", onclick: async () => {
        onTaken();
        toast((await copyText(`${to}\n${subject}\n\n${body}`)) ? "Copied, with the address on top." : "Couldn't copy");
      } }, "Copy the text"),
      h("a.btn.btn-primary", { href: `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`, onclick: onTaken }, "Write the email")),
  ];
}

export function emailDialog(o) {
  const dialog = h("dialog.ed-dialog.ask-dialog", { "aria-labelledby": "email-title" }, h("form", { method: "dialog" }, parts(o)));
  dialog.addEventListener("click", (e) => e.target === dialog && dialog.close());
  dialog.addEventListener("close", () => dialog.remove());
  document.body.appendChild(dialog);
  dialog.showModal();
  return dialog;
}
