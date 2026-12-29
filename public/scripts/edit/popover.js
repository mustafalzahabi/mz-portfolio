/**
 * A small edit box that opens next to the thing being edited (a location, a
 * link button…). It is placed like the menus, so it never runs off the screen,
 * and on phones it docks to the bottom above the keyboard.
 * Fields save as they change; Escape, Done or a tap outside closes it.
 */
import { h, svgIcon } from "../utils.js";
import { ICONS } from "../icons.js";
import { fitInViewport, showOnTop } from "../account.js";

let current = null;

export function closePopover() {
  current?.close();
}

/**
 * anchor: the element it opens beside.
 * title: a short heading. fields: nodes to show.
 * actions: [{ label, icon, danger, onclick }] shown left of Done.
 */
export function editPopover(anchor, { title, fields, actions = [], note = "", wide = false }) {
  closePopover();
  const done = h("button.btn.btn-primary.ed-pop-done", { type: "button", onclick: () => close() }, "Done");
  const box = h(`div.ed-pop${wide ? ".is-wide" : ""}`, { role: "dialog", "aria-label": title },
    h("div.ed-pop-title", title),
    h("div.ed-pop-fields", fields),
    note ? h("p.ed-pop-note", note) : null,
    h("div.ed-pop-actions",
      actions.filter(Boolean).map((a) => h(`button.btn.btn-ghost.ed-pop-action${a.danger ? ".is-danger" : ""}`, { type: "button", onclick: () => { close(); a.onclick(); } }, a.icon ? svgIcon(ICONS[a.icon]) : null, a.label)),
      done));
  // inside the window it was opened from: a modal window makes everything outside it unclickable
  (anchor.closest?.("dialog[open]") || document.body).appendChild(box);
  showOnTop(box);
  const phone = matchMedia("(max-width: 599px)").matches;
  if (!phone) fitInViewport(box, anchor);

  const onDown = (e) => {
    // a tap on another editable item opens its own box (its handler runs after this)
    if (!box.contains(e.target) && !e.target.closest?.(".date-picker")) close();
  };
  const onKey = (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
      if (anchor.isConnected) anchor.focus?.();
    } else if (e.key === "Enter" && e.target.matches("input:not([type=checkbox])") && !e.defaultPrevented) {
      // Enter saves and closes (the blur in close() commits the field)
      e.preventDefault();
      close();
    }
  };
  const onScroll = (e) => {
    if (!phone && !(e.target instanceof Node && box.contains(e.target)) && anchor.isConnected) fitInViewport(box, anchor);
  };
  setTimeout(() => document.addEventListener("pointerdown", onDown, true));
  box.addEventListener("keydown", onKey);
  addEventListener("scroll", onScroll, { capture: true, passive: true });

  function close() {
    if (current !== api) return;
    current = null;
    // commit a field still being typed in
    if (box.contains(document.activeElement)) document.activeElement.blur();
    document.removeEventListener("pointerdown", onDown, true);
    removeEventListener("scroll", onScroll, { capture: true });
    box.remove();
  }
  const api = { close, box };
  current = api;
  requestAnimationFrame(() => box.querySelector("input")?.focus({ preventScroll: true }));
  return api;
}
