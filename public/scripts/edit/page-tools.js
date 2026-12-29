// ============================================================================
// PAGE TOOLS — the home page's sections and entries, edited from the ribbon's
// Home tab, as the resume editor does it: click anything on the page and its
// section and entry are picked (a soft outline shows which); Home then has a
// new entry, highlights, move, duplicate and delete for the entry, and move
// and hide for the section. Nothing floats over the page itself.
// ============================================================================

import { rbButton, rbGroup } from "./ribbon.js";
import { h } from "../utils.js";

/**
 * @param {object} o
 * @param {(key: string) => object|null} o.spec      a section's { label, noun, fields } (null: no entries, like About)
 * @param {(key: string) => object[]} o.items        its entries in the draft resume (the live array)
 * @param {() => number|null} o.projectIndex         the project being edited on its own page
 * @param {(key: string) => string} o.label          a section's name
 * @param {(key: string) => void} o.add              adds an entry and goes to it
 * @param {() => string[]} o.order                   the sections' order, from the settings
 * @param {(order: string[]) => void} o.setOrder
 * @param {(key: string) => void} o.hide
 * @param {() => void} o.changed
 * @param {(selector: string) => void} o.focus       focuses a field once the page is redrawn
 * @param {(text: string) => void} o.say
 */
export function createPageTools({ spec, items, projectIndex, label, add, order, setOrder, hide, changed, focus, say }) {
  let picked = { key: "", index: -1, line: -1 };
  let page = ""; // "profile", "project" or "" (nothing to pick here)
  let follow = false; // after a move: bring what moved back into view

  const sectionEl = (key) => document.querySelector(`#view section[data-section="${CSS.escape(key)}"]`);
  const base = () => (page === "project" ? "#view .project-page" : `#view section[data-section="${picked.key}"] [data-ed-index="${picked.index}"]`);
  const entry = () => (picked.index >= 0 ? items(picked.key)[picked.index] : null);
  const lines = () => (Array.isArray(entry()?.highlights) ? entry().highlights : []);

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
  const newBtn = button("plus", "New entry", () => add(picked.key), { big: true });
  const lineBtn = button("list", "New highlight", () => {
    const next = [...lines(), ""];
    entry().highlights = next;
    picked.line = next.length - 1;
    changed();
    focus(`${base()} [data-field="highlights.${picked.line}"]`);
  }, { title: "Add a highlight to this entry" });
  const lineX = button("minus", "Delete highlight", () => {
    const next = lines().slice();
    next.splice(picked.line, 1);
    if (next.length) entry().highlights = next;
    else delete entry().highlights;
    picked.line = -1;
    changed();
  }, { cls: ".is-mini", title: "Delete the highlight you're in" });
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
    items(picked.key).splice(picked.index + 1, 0, structuredClone(entry()));
    picked.index += 1;
    follow = true;
    changed();
  }, { cls: ".is-mini" });
  const delBtn = button("trash", "Delete", () => {
    const what = spec(picked.key)?.noun || "entry";
    items(picked.key).splice(picked.index, 1);
    picked = { key: picked.key, index: -1, line: -1 };
    changed();
    say(`${what[0].toUpperCase()}${what.slice(1)} deleted. Undo brings it back.`);
  }, { cls: ".is-mini.is-danger" });
  const entryGroup = rbGroup("Entry", newBtn, lineBtn, lineX, upBtn, downBtn, dupBtn, delBtn);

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
    picked = { key: "", index: -1, line: -1 };
    hide(key);
  });
  const sectionGroup = rbGroup("Section", secUp, secDown, secHide);
  const hintGroup = rbGroup("Selection", h("span.ed-rb-empty", "Click a section or an entry to add to it, move, copy or remove it"));

  function refresh() {
    const s = picked.key ? spec(picked.key) : null;
    const list = s ? items(picked.key) : [];
    if (picked.index >= list.length) picked.index = -1;
    if (picked.line >= lines().length) picked.line = -1;
    const has = picked.index >= 0;
    const noun = s?.noun || "entry";
    const project = page === "project";
    const hl = !!s?.fields?.some(([k]) => k === "highlights");
    hintGroup.hidden = page !== "profile" || !!picked.key;
    entryGroup.hidden = !page || !s;
    entryGroup.setAttribute("aria-label", s?.label || "Entry");
    entryGroup.querySelector(".ed-rb-caption").textContent = s?.label || "Entry";
    sectionGroup.hidden = page !== "profile" || !picked.key;
    // on a project's page only its highlights are here; the rest is in the Project tab
    for (const b of [newBtn, upBtn, downBtn, dupBtn, delBtn]) b.hidden = project;
    lineBtn.hidden = lineX.hidden = !hl;
    name(newBtn, `New ${noun}`);
    name(upBtn, "Move up", `Move this ${noun} up`);
    name(downBtn, "Move down", `Move this ${noun} down`);
    name(dupBtn, "Duplicate", `Duplicate this ${noun}`);
    name(delBtn, "Delete", `Delete this ${noun}`);
    lineBtn.disabled = !has;
    lineX.disabled = !has || picked.line < 0;
    upBtn.disabled = !has || picked.index === 0;
    downBtn.disabled = !has || picked.index === list.length - 1;
    dupBtn.disabled = delBtn.disabled = !has;
    if (picked.key && page === "profile") {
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
    document.querySelectorAll("#view .is-picked").forEach((x) => x.classList.remove("is-picked"));
    if (page !== "profile" || !picked.key) return;
    const el = (picked.index >= 0 && document.querySelector(base())) || sectionEl(picked.key)?.querySelector(".section-title");
    el?.classList.add("is-picked");
    if (follow && el) {
      follow = false;
      const r = el.getBoundingClientRect();
      if (r.top < innerHeight * 0.2 || r.bottom > innerHeight * 0.85) el.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }

  const onPick = (e) => {
    const t = e.target;
    if (!page || !t.closest?.("#view")) return;
    const line = t.closest('[data-field^="highlights."]:not([data-source])');
    const n = line ? Number(line.dataset.field.split(".")[1]) : -1;
    if (page === "project") picked.line = n;
    else {
      const s = t.closest("section[data-section]");
      const card = t.closest("[data-ed-index]");
      picked = { key: s?.dataset.section || "", index: s && card ? Number(card.dataset.edIndex) : -1, line: n };
    }
    refresh();
  };
  document.addEventListener("pointerdown", onPick, true);
  document.addEventListener("focusin", onPick);

  return {
    groups: [entryGroup, sectionGroup, hintGroup],
    /** The page was drawn: "profile", "project" (its own page) or anything else. */
    page(kind) {
      const was = page;
      page = kind === "profile" || (kind === "project" && projectIndex() != null) ? kind : "";
      if (page === "project") picked = { key: "projects", index: projectIndex(), line: was === "project" ? picked.line : -1 };
      else if (was !== page) picked = { key: "", index: -1, line: -1 };
      refresh();
    },
    /** Picks a section (from the Sections pane). */
    pick(key, index = -1) {
      picked = { key, index, line: -1 };
      refresh();
    },
    remove() {
      document.removeEventListener("pointerdown", onPick, true);
      document.removeEventListener("focusin", onPick);
    },
  };
}
