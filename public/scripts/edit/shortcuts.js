// ============================================================================
// KEYBOARD SHORTCUTS — one list for every editor. It drives the keys
// themselves (match), the tooltips ("Bold (Ctrl+B)"), aria-keyshortcuts, the
// shortcuts window (Ctrl+/ or ?) and the docs page.
//
// The keys follow Google Docs and Word, which most people already know, and
// leave out the browser's own (Ctrl+T, Ctrl+W, Ctrl+N, Ctrl+L, Ctrl+1…9 switch
// tabs, Ctrl+D bookmarks, Ctrl+H history, Ctrl+J downloads, Ctrl+Shift+N/T/W…).
//   Google Docs: https://support.google.com/docs/answer/179738
//   Word:        https://support.microsoft.com/office/95ef89dd-7142-4b50-afb2-f762f663ceb2
//   Browser-reserved keys: https://www.chromium.org/developers/design-documents/extensions/proposed-changes/apis-under-development/browser-keys/
// A shortcut that is a single key (?) can be turned off (WCAG 2.1.4):
//   https://www.w3.org/WAI/WCAG21/Understanding/character-key-shortcuts
//
// Keys are written "Mod+Shift+Z": Mod is Ctrl (⌘ on a Mac). A shortcut with
// other keys on a Mac gives { mac, other }.
// ============================================================================

import { h, svgIcon } from "../utils.js";
import { ICONS } from "../icons.js";

/** Where a shortcut works: the portfolio window, the resume, a blog post, a custom tab's text. */
export const CONTEXTS = { portfolio: "Portfolio", resume: "Resume", post: "Blog post", tab: "Custom tab" };
const ALL = Object.keys(CONTEXTS);
const WRITING = ["post", "tab"];

export const GROUPS = ["General", "Text", "Paragraph", "View & zoom", "In a field"];

export const SHORTCUTS = [
  // General
  { id: "save", keys: ["Mod+S"], label: "Save", note: "The draft (to your account when signed in); a post saves the post", group: "General", in: ["portfolio", "resume", "post"] },
  { id: "publish", keys: ["Mod+Enter"], label: "Publish", group: "General", in: ["portfolio", "resume", "post"] },
  { id: "undo", keys: ["Mod+Z"], label: "Undo", group: "General", in: ALL },
  { id: "redo", keys: ["Mod+Shift+Z", "Mod+Y"], label: "Redo", group: "General", in: ALL },
  { id: "print", keys: ["Mod+P"], label: "Print preview", note: "Pressed again in the preview, prints", group: "General", in: ["resume", "post"] },
  { id: "ribbon", keys: ["Mod+F1"], label: "Show or hide the ribbon", group: "General", in: ALL },
  { id: "rename", keys: ["F2"], label: "Rename the open tab", group: "General", in: ["tab"] },
  { id: "help", keys: ["Mod+/", "?"], label: "Keyboard shortcuts", note: "? works outside text and can be turned off", group: "General", in: ALL },
  { id: "escape", keys: ["Esc"], label: "Close a menu, box or preview", note: "Never closes an editor", group: "General", in: ALL },
  // Text
  { id: "bold", keys: ["Mod+B"], label: "Bold", group: "Text", in: WRITING },
  { id: "italic", keys: ["Mod+I"], label: "Italic", group: "Text", in: WRITING },
  { id: "strike", keys: [{ mac: "Mod+Shift+X", other: "Alt+Shift+5" }], label: "Strikethrough", group: "Text", in: WRITING },
  { id: "code", keys: ["Mod+E"], label: "Code", group: "Text", in: WRITING },
  { id: "link", keys: ["Mod+K"], label: "Link", group: "Text", in: WRITING },
  // Paragraph
  { id: "heading", keys: ["Mod+Alt+1"], label: "Heading", group: "Paragraph", in: WRITING },
  { id: "subheading", keys: ["Mod+Alt+2"], label: "Subheading", group: "Paragraph", in: WRITING },
  { id: "normal", keys: ["Mod+Alt+0"], label: "Normal text", group: "Paragraph", in: WRITING },
  { id: "ordered", keys: ["Mod+Shift+7"], label: "Numbered list", group: "Paragraph", in: WRITING },
  { id: "list", keys: ["Mod+Shift+8"], label: "Bulleted list", group: "Paragraph", in: WRITING },
  { id: "quote", keys: ["Mod+Shift+9"], label: "Quote", group: "Paragraph", in: WRITING },
  { id: "codeBlock", keys: ["Mod+Alt+Shift+C"], label: "Code block", group: "Paragraph", in: WRITING },
  { id: "markdownTyping", keys: ["## ", "- ", "1. ", "> ", "```"], label: "Start a heading, list, quote or code block", note: "Typed at the start of a line in Write", group: "Paragraph", in: WRITING, typed: true },
  // View & zoom
  { id: "zoomIn", keys: ["Mod+="], label: "Zoom in", group: "View & zoom", in: ["resume", "post"] },
  { id: "zoomOut", keys: ["Mod+-"], label: "Zoom out", group: "View & zoom", in: ["resume", "post"] },
  { id: "zoom100", keys: ["Mod+0"], label: "Actual size (100%)", group: "View & zoom", in: ["resume", "post"] },
  { id: "zoomWheel", keys: ["Mod+Wheel"], label: "Zoom with the mouse wheel", group: "View & zoom", in: ["resume", "post"], typed: true },
  // In a field (documented; the field handles them)
  { id: "enter", keys: ["Enter"], label: "New paragraph, or the next part of a one-line field", group: "In a field", in: ALL, typed: true },
  { id: "lineBreak", keys: ["Shift+Enter"], label: "Line break in the same paragraph", group: "In a field", in: ALL, typed: true },
  { id: "nextField", keys: ["Tab", "Shift+Tab"], label: "Next or previous field", group: "In a field", in: ALL, typed: true },
  { id: "cancel", keys: ["Esc"], label: "Cancel a rename, or close the box you're in", group: "In a field", in: ALL, typed: true },
];

const byId = new Map(SHORTCUTS.map((s) => [s.id, s]));

export const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent || "");

/** The key combinations of a shortcut on this platform ("Mod+B"…). */
export function keysOf(id, mac = isMac()) {
  const s = typeof id === "string" ? byId.get(id) : id;
  return s ? s.keys.map((k) => (typeof k === "string" ? k : mac ? k.mac : k.other)) : [];
}

const NAMES = {
  mac: { Mod: "⌘", Alt: "⌥", Shift: "⇧", Enter: "Return", Esc: "Esc", "-": "−", Wheel: "scroll" },
  other: { Mod: "Ctrl", Alt: "Alt", Shift: "Shift", Enter: "Enter", Esc: "Esc", "-": "−", Wheel: "scroll" },
};
/** One combination as the keys to press, each on its own: ["Ctrl", "Shift", "Z"]. */
export function keyParts(combo, mac = isMac()) {
  if (/\s$/.test(combo)) return [combo.trim(), "Space"];
  if (combo === "```") return [combo];
  const names = NAMES[mac ? "mac" : "other"];
  // "Mod+=" and "Mod+-": the last part may be the + sign's neighbours, never split on them
  return combo.split(/\+(?=.)/).map((k) => names[k] || (k.length === 1 ? k.toUpperCase() : k));
}
/** One combination as text: "Ctrl+Shift+Z", "⌘⇧Z" on a Mac. */
export function keyText(combo, mac = isMac()) {
  return keyParts(combo, mac).join(mac ? "" : "+");
}
/** For a tooltip: "Bold (Ctrl+B)". */
export function tip(id, label = byId.get(id)?.label || "", mac = isMac()) {
  const keys = keysOf(id, mac);
  return keys.length ? `${label} (${keys.map((k) => keyText(k, mac)).join(" or ")})` : label;
}
/** The aria-keyshortcuts value: "Control+B", "Meta+B" on a Mac. */
export function ariaKeys(id, mac = isMac()) {
  const s = byId.get(id);
  if (!s || s.typed) return null;
  const names = { Mod: mac ? "Meta" : "Control", Alt: "Alt", Shift: "Shift", Esc: "Escape", "=": "Equal", "-": "Minus", "/": "Slash" };
  return keysOf(s, mac).map((c) => c.split(/\+(?=.)/).map((k) => names[k] || k).join("+")).join(" ");
}
/** Puts the shortcut on a button: its tooltip and aria-keyshortcuts. */
export function labelKeys(el, id, label) {
  el.title = tip(id, label);
  const a = ariaKeys(id);
  if (a) el.setAttribute("aria-keyshortcuts", a);
  return el;
}

/** Does this key press match the combination? Layout-proof for digits and letters held with Alt. */
export function matches(e, combo, mac = isMac()) {
  const parts = combo.split(/\+(?=.)/);
  const key = parts.pop();
  const want = { mod: parts.includes("Mod"), alt: parts.includes("Alt"), shift: parts.includes("Shift") };
  const mod = mac ? e.metaKey : e.ctrlKey;
  const other = mac ? e.ctrlKey : e.metaKey;
  if (key === "?") return !mod && !e.altKey && !other && e.key === "?";
  if (mod !== want.mod || e.altKey !== want.alt || other) return false;
  // "+" is Shift+= on most keyboards: Mod+= takes it either way
  if (key === "=") return e.key === "=" || e.key === "+" || e.code === "Equal" || e.code === "NumpadAdd";
  if (key === "-") return !e.shiftKey && (e.key === "-" || e.code === "Minus" || e.code === "NumpadSubtract");
  if (e.shiftKey !== want.shift) return false;
  if (/^\d$/.test(key)) return e.code === `Digit${key}` || e.code === `Numpad${key}`;
  if (/^[A-Z]$/.test(key)) return e.key?.toLowerCase() === key.toLowerCase() || ((e.altKey || e.shiftKey) && e.code === `Key${key}`);
  if (key === "/") return e.key === "/" || e.code === "Slash";
  if (key === "Esc") return e.key === "Escape";
  return e.key === key;
}

/** The shortcut this key press is, among the ids given (or all in the context). */
export function shortcutFor(e, ids, mac = isMac()) {
  for (const id of ids) {
    const s = byId.get(id);
    if (s && !s.typed && keysOf(s, mac).some((c) => matches(e, c, mac))) return id;
  }
  return null;
}

// ---------- the single-key shortcut (?) can be switched off ----------
const SINGLE_KEY = "mz-single-key-shortcuts";
export const singleKeysOn = () => {
  try { return localStorage.getItem(SINGLE_KEY) !== "off"; } catch { return true; }
};
const setSingleKeys = (on) => {
  try { localStorage.setItem(SINGLE_KEY, on ? "on" : "off"); } catch { /* private mode */ }
};
/** Typing somewhere (a field or editable text): single keys are text there, not shortcuts. */
export const inText = (el) => el instanceof Element && Boolean(el.closest("input, textarea, select, [contenteditable]:not([contenteditable=false])"));

/** The keys to press, as chips: <kbd>Ctrl</kbd><kbd>B</kbd>; alternatives with "or". */
export function keyChips(id, mac = isMac()) {
  const out = [];
  keysOf(id, mac).forEach((combo, i) => {
    if (i) out.push(h("span.ed-keys-or", "or"));
    out.push(h("span.ed-keys-combo", keyParts(combo, mac).map((k) => h("kbd", k))));
  });
  return out;
}

// ---------- the shortcuts window: searchable, grouped, this editor's first ----------
let openDialog = null;
/**
 * @param {keyof CONTEXTS} [where]  the editor it was opened from: its shortcuts come first,
 *                                  the others are shown greyed, as "in other editors"
 */
export function showShortcuts(where = "portfolio") {
  if (openDialog) return openDialog.querySelector("input")?.focus();
  const mac = isMac();
  const search = h("input.input.ed-keys-search", { type: "search", placeholder: "Search shortcuts", "aria-label": "Search shortcuts", autocomplete: "off" });
  const singleBox = h("input", { type: "checkbox", checked: singleKeysOn(), onchange: () => setSingleKeys(singleBox.checked) });
  const rows = [];
  const groups = GROUPS.map((g) => {
    const list = SHORTCUTS.filter((s) => s.group === g);
    const here = list.filter((s) => s.in.includes(where));
    const other = list.filter((s) => !s.in.includes(where));
    const row = (s, off) => {
      const tr = h(`tr${off ? ".is-other" : ""}`,
        h("th", { scope: "row" }, h("span.ed-keys-label", s.label), s.note ? h("small", s.note) : null,
          off ? h("small.ed-keys-where", `In ${s.in.map((c) => CONTEXTS[c].toLowerCase()).join(", ")}`) : null),
        h("td", keyChips(s, mac)));
      tr.dataset.find = `${s.label} ${s.note || ""} ${keysOf(s, mac).map((c) => keyText(c, mac)).join(" ")}`.toLowerCase();
      rows.push(tr);
      return tr;
    };
    const section = h("section.ed-keys-group", h("h3", g),
      h("table.ed-keys-table", h("tbody", ...here.map((s) => row(s, false)), ...other.map((s) => row(s, true)))));
    return section;
  });
  const empty = h("p.ed-keys-empty", { hidden: true }, "No shortcut matches.");
  search.addEventListener("input", () => {
    const q = search.value.trim().toLowerCase();
    let any = false;
    rows.forEach((tr) => {
      tr.hidden = Boolean(q) && !tr.dataset.find.includes(q);
      any ||= !tr.hidden;
    });
    groups.forEach((g) => (g.hidden = ![...g.querySelectorAll("tr")].some((tr) => !tr.hidden)));
    empty.hidden = any;
  });
  const close = h("button.ed-doc-btn.is-icon.ed-keys-close", { type: "button", "aria-label": "Close", title: "Close (Esc)", onclick: () => dialog.close() }, svgIcon(ICONS.close));
  const dialog = h("dialog.ed-keys-dialog", { "aria-labelledby": "ed-keys-title" },
    h("header.ed-keys-head",
      h("h2", { id: "ed-keys-title" }, "Keyboard shortcuts"),
      h("span.ed-keys-ctx", CONTEXTS[where] || ""),
      close),
    h("div.ed-keys-tools", search,
      h("label.ed-keys-single", singleBox, h("span", "Single-key shortcuts (", h("kbd", "?"), ")"))),
    h("div.ed-keys-body", ...groups, empty),
    h("p.ed-keys-foot", mac ? "⌘ Command · ⌥ Option · ⇧ Shift" : "On a Mac, Ctrl is ⌘ and Alt is ⌥."));
  dialog.addEventListener("close", () => {
    dialog.remove();
    openDialog = null;
  });
  dialog.addEventListener("click", (e) => e.target === dialog && dialog.close()); // the backdrop
  document.body.appendChild(dialog);
  openDialog = dialog;
  dialog.showModal();
  search.focus();
}
