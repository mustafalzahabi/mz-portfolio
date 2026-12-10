// ============================================================================
// SETTINGS UI — shared by Site settings (what visitors see) and Account
// settings (yours): an overlay, full screen on phones and a large panel on
// desktop, with groups in a side menu (chips on phones) that follows the
// scroll, cards with a plain title and a line about them, and a search.
// No editor dependencies, so Account settings loads it outside edit mode.
// ============================================================================

import { h, svgIcon } from "../utils.js";
import { ICONS } from "../icons.js";

const GROUP_ICONS = { style: "palette", layout: "layers", content: "doc", resume: "file", sharing: "share", advanced: "code" };

/**
 * Settings as two levels: a short list of groups (each row says what's in it),
 * then one group's cards with a back button. Search covers everything.
 * @param {object} o
 * @param {{ id, title, icon?, cards: { name, title, desc, body }[] }[]} o.groups
 * @param {string} [o.query]                 the search text to start with
 * @param {(q: string) => void} [o.onQuery]  remembers the search
 * @param {string} [o.group]                 the group to open on
 * @param {(id: string) => void} [o.onGroup] remembers the open group
 * @param {Node} [o.notice]                  shown on the first page (e.g. warnings)
 * @param {string} [o.placeholder]
 */
export function settingsLayout({ groups, query = "", onQuery = () => {}, group = "", onGroup = () => {}, notice = null, placeholder = "Search settings" }) {
  const list = groups.map((g) => ({ ...g, cards: g.cards.filter((c) => c && c.body) })).filter((g) => g.cards.length);
  const cards = new Map();
  for (const g of list) for (const c of g.cards) {
    // one setting alone: its own label is the card's title, so the card head goes
    const single = c.body.querySelectorAll(":scope > .ed-field").length === 1 && c.body.children.length === 1;
    cards.set(c.name, h(`section.ed-set-card${single ? ".is-single" : ""}`, { id: `set-${c.name}`, dataset: { name: c.name, group: g.id } },
      single ? h("header.ed-set-head.ed-visually-hidden", h("h3", c.title)) : h("header.ed-set-head", h("h3", c.title), c.desc ? h("p", c.desc) : null), c.body));
  }
  const view = h("div.ed-set-view");
  const search = h("input.input.ed-search", { type: "search", placeholder, "aria-label": placeholder, value: query });
  const top = () => view.closest(".ed-settings")?.scrollTo({ top: 0 });

  const home = () => {
    onGroup("");
    view.replaceChildren(notice || "", h("nav.ed-set-home", { "aria-label": "Setting groups" }, list.map((g) =>
      h("button.ed-set-home-item", { type: "button", dataset: { group: g.id }, onclick: () => open(g.id, true) },
        h("span.ed-set-home-icon", svgIcon(ICONS[g.icon || GROUP_ICONS[g.id]] || ICONS.sliders)),
        h("span.ed-set-home-text", h("strong", g.title), h("span", g.cards.map((c) => c.title).join(" · "))),
        svgIcon(ICONS.chevronRight)))));
  };
  const open = (id, focus = false) => {
    const g = list.find((x) => x.id === id);
    if (!g) return home();
    onGroup(id);
    const back = h("button.ed-set-back", { type: "button", onclick: () => { home(); top(); view.querySelector(`[data-group="${id}"]`)?.focus(); } }, svgIcon(ICONS.chevronLeft || ICONS.chevronRight), "All settings");
    for (const c of g.cards) { const el = cards.get(c.name); el.hidden = false; el.querySelectorAll(".ed-field").forEach((f) => (f.hidden = false)); }
    view.replaceChildren(back, h("h2.ed-set-title", g.title), ...g.cards.map((c) => cards.get(c.name)));
    if (focus) { top(); back.focus(); }
  };
  const results = (q) => {
    let any = 0;
    const shown = [];
    for (const card of cards.values()) {
      const hitCard = card.querySelector(".ed-set-head").textContent.toLowerCase().includes(q);
      let hits = 0;
      for (const f of card.querySelectorAll(".ed-field")) {
        const hit = hitCard || f.textContent.toLowerCase().includes(q);
        f.hidden = !hit;
        hits += hit;
      }
      card.hidden = false;
      if (hitCard || hits) { shown.push(card); any++; }
    }
    view.replaceChildren(any ? h("p.ed-set-count", `${any} ${any === 1 ? "match" : "matches"}`) : h("p.muted.ed-no-match", `Nothing matches “${search.value}”.`), ...shown);
  };
  const route = () => {
    const q = search.value.trim().toLowerCase();
    onQuery(search.value);
    if (q) results(q);
    else if (group) open(group);
    else home();
  };
  search.addEventListener("input", route);
  const origOnGroup = onGroup;
  onGroup = (id) => { group = id; origOnGroup(id); };
  route();
  return h("div.ed-panel.ed-set-layout", h("div.ed-set-search", h("span.ed-search-wrap", svgIcon(ICONS.search), search)), view);
}

/**
 * The overlay. `content` is placed in its scrolling area (.ed-settings).
 * Returns the <dialog>; closing removes it and calls onClose.
 */
export function openOverlay({ title, content, onClose = () => {}, className = "", drawer = false }) {
  const id = `ov-${Math.random().toString(36).slice(2, 8)}`;
  const scroller = h("div.ed-settings", content);
  const dialog = h(`dialog.ed-settings-dialog${className}`, { "aria-labelledby": id },
    h("header.ed-settings-head",
      h("h2", { id }, title),
      h("button.ed-icon-btn", { type: "button", "aria-label": `Close ${title.toLowerCase()}`, title: "Close", onclick: () => dialog.close() }, svgIcon(ICONS.close))),
    scroller);
  dialog.addEventListener("click", (e) => e.target === dialog && dialog.close()); // the backdrop
  dialog.addEventListener("close", () => {
    dialog.remove();
    onClose();
  });
  document.body.appendChild(dialog);
  if (drawer) {
    // beside the page, which stays live: changes show as they are made
    dialog.classList.add("is-drawer");
    document.body.classList.add("has-drawer");
    dialog.addEventListener("keydown", (e) => e.key === "Escape" && !e.target.closest?.(".ui-select.is-open") && dialog.close());
    dialog.addEventListener("close", () => document.body.classList.remove("has-drawer"));
    dialog.show();
  } else dialog.showModal();
  scroller.querySelector(".ed-search")?.focus();
  return dialog;
}

/** A labelled row (search finds it by its text). */
export function settingRow(label, control, hint = "") {
  return h("div.ed-field.ed-set-row", h("div.ed-set-row-text", h("span.ed-label", label), hint ? h("span.ed-hint", hint) : null), control);
}

/** A row of choices (radio-like buttons); calls onPick(value). */
export function segmented(options, value, onPick, label) {
  const wrap = h("div.ed-seg", { role: "radiogroup", "aria-label": label });
  const draw = (current) => wrap.replaceChildren(...options.map(([v, text]) =>
    h("button.ed-seg-btn", { type: "button", role: "radio", "aria-checked": String(v === current), "aria-pressed": String(v === current), onclick: () => {
      draw(v);
      onPick(v);
    } }, text)));
  draw(value);
  return wrap;
}
