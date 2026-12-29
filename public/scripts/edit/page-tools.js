// ============================================================================
// PAGE TOOLS — the home page's sections and entries, arranged from the ribbon's
// Home tab: click anything on the page and its section and entry are picked (a
// soft outline shows which); Home then moves, duplicates or deletes the entry,
// and moves or hides the section. The buttons stay in one place, so moving
// something three times is three clicks. Adding is on the page itself, where
// the new thing goes.
// ============================================================================

import { rbButton, rbGroup } from "./ribbon.js";
import { h } from "../utils.js";

/**
 * @param {object} o
 * @param {(key: string) => object|null} o.spec      a section's { label, noun, fields } (null: no entries, like About)
 * @param {(key: string) => object[]} o.items        its entries in the draft resume (the live array)
 * @param {(key: string) => string} o.label          a section's name
 * @param {() => string[]} o.order                   the sections' order, from the settings
 * @param {(order: string[]) => void} o.setOrder
 * @param {(key: string) => void} o.hide
 * @param {() => void} o.changed
 * @param {(text: string) => void} o.say
 */
export function createPageTools({ spec, items, label, order, setOrder, hide, changed, say }) {
  let picked = { key: "", index: -1 };
  let on = false; // the home page is showing
  let follow = false; // after a move: bring what moved back into view

  const sectionEl = (key) => document.querySelector(`#view section[data-section="${CSS.escape(key)}"]`);
  const cardEl = () => document.querySelector(`#view section[data-section="${CSS.escape(picked.key)}"] [data-ed-index="${picked.index}"]`);

  // what's being typed is kept first: a field saves when it loses focus
  const act = (fn) => () => {
    const a = document.activeElement;
    if (a?.closest?.("#view")) a.blur();
    fn();
    refresh();
  };
  const button = (icon, text, fn, o = {}) => rbButton(icon, text, act(fn), { keep: false, ...o });
  const name = (el, text, title = text) => {
    el.lastChild.textContent = text;
    el.title = title;
    el.setAttribute("aria-label", title);
  };

  // ---------- the entry ----------
  const shift = (d) => {
    const list = items(picked.key);
    const j = picked.index + d;
    if (j < 0 || j >= list.length) return;
    [list[picked.index], list[j]] = [list[j], list[picked.index]];
    picked.index = j;
    follow = true;
    changed();
  };
  const upBtn = button("chevronUp", "Move up", () => shift(-1), { cls: ".is-mini" });
  const downBtn = button("chevronDown", "Move down", () => shift(1), { cls: ".is-mini" });
  const dupBtn = button("copy", "Duplicate", () => {
    items(picked.key).splice(picked.index + 1, 0, structuredClone(items(picked.key)[picked.index]));
    picked.index += 1;
    follow = true;
    changed();
  });
  const delBtn = button("trash", "Delete", () => {
    const what = spec(picked.key)?.noun || "entry";
    items(picked.key).splice(picked.index, 1);
    picked = { key: picked.key, index: -1 };
    changed();
    say(`${what[0].toUpperCase()}${what.slice(1)} deleted. Undo brings it back.`);
  }, { cls: ".is-danger" });
  const entryGroup = rbGroup("Entry", upBtn, downBtn, dupBtn, delBtn);

  // ---------- the section ----------
  /** The sections as the page shows them: moving goes past the next one you can see. */
  const shown = () => [...document.querySelectorAll("#view section[data-section]")].map((s) => s.dataset.section).filter((k) => order().includes(k));
  const moveSection = (d) => {
    const other = shown()[shown().indexOf(picked.key) + d];
    if (!other) return;
    const next = order().filter((k) => k !== picked.key);
    next.splice(next.indexOf(other) + (d > 0 ? 1 : 0), 0, picked.key);
    follow = true;
    setOrder(next);
  };
  const secUp = button("arrowUp", "Move section up", () => moveSection(-1), { cls: ".is-mini" });
  const secDown = button("arrowDown", "Move section down", () => moveSection(1), { cls: ".is-mini" });
  const secHide = button("eyeOff", "Hide section", () => {
    const key = picked.key;
    picked = { key: "", index: -1 };
    hide(key);
  });
  const sectionGroup = rbGroup("Section", secUp, secDown, secHide);
  const hintGroup = rbGroup("Selection", h("span.ed-rb-empty", "Click a section or an entry to move, copy or remove it"));

  function refresh() {
    const s = picked.key ? spec(picked.key) : null;
    const list = s ? items(picked.key) : [];
    if (picked.index >= list.length) picked.index = -1;
    const noun = s?.noun || "entry";
    hintGroup.hidden = !on || !!picked.key;
    entryGroup.hidden = !on || picked.index < 0;
    sectionGroup.hidden = !on || !picked.key;
    entryGroup.setAttribute("aria-label", s?.label || "Entry");
    entryGroup.querySelector(".ed-rb-caption").textContent = s?.label || "Entry";
    name(upBtn, "Move up", `Move this ${noun} up`);
    name(downBtn, "Move down", `Move this ${noun} down`);
    name(dupBtn, "Duplicate", `Duplicate this ${noun}`);
    name(delBtn, "Delete", `Delete this ${noun}`);
    upBtn.disabled = picked.index <= 0;
    downBtn.disabled = picked.index >= list.length - 1;
    if (on && picked.key) {
      const at = shown().indexOf(picked.key);
      const what = label(picked.key);
      name(secUp, "Section up", `Move ${what} up`);
      name(secDown, "Section down", `Move ${what} down`);
      name(secHide, `Hide ${what}`, `Hide ${what} from visitors (View → Hidden shows it again)`);
      secUp.disabled = at <= 0;
      secDown.disabled = at < 0 || at >= shown().length - 1;
    }
    mark();
  }

  /** The soft outline on what the tools work on. */
  function mark() {
    document.querySelectorAll("#view .is-picked:not(.slide)").forEach((x) => x.classList.remove("is-picked"));
    if (!on || !picked.key) return;
    const el = (picked.index >= 0 && cardEl()) || sectionEl(picked.key)?.querySelector(".section-title");
    el?.classList.add("is-picked");
    if (follow && el) {
      follow = false;
      const r = el.getBoundingClientRect();
      if (r.top < innerHeight * 0.2 || r.bottom > innerHeight * 0.85) el.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }

  const onPick = (e) => {
    const t = e.target;
    if (!on || !t.closest?.("#view")) return;
    const s = t.closest("section[data-section]");
    const card = t.closest("[data-ed-index]");
    picked = { key: s?.dataset.section || "", index: s && card ? Number(card.dataset.edIndex) : -1 };
    refresh();
  };
  document.addEventListener("pointerdown", onPick, true);
  document.addEventListener("focusin", onPick);

  return {
    groups: [entryGroup, sectionGroup, hintGroup],
    /** The page was drawn: is it the home page? */
    page(home) {
      if (on !== home) picked = { key: "", index: -1 };
      on = home;
      refresh();
    },
    /** Picks a section (from the Sections pane). */
    pick(key, index = -1) {
      picked = { key, index };
      refresh();
    },
    remove() {
      document.removeEventListener("pointerdown", onPick, true);
      document.removeEventListener("focusin", onPick);
    },
  };
}
