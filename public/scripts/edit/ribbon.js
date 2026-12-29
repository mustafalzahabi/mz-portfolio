// ============================================================================
// RIBBON — the Word-style toolbar shared by the resume editor, the tab editor
// and the post editor: tabs of grouped buttons, one big button and stacked
// small ones per group, collapsible. On phones (styles/edit.css) the tabs sit
// at the bottom and tapping the open tab again tucks its tools away.
// ============================================================================

import { h, svgIcon } from "../utils.js";
import { ICONS } from "../icons.js";
import { dropdown } from "../account.js";
import { labelKeys } from "./shortcuts.js";

export const phone = () => matchMedia("(max-width: 899px)").matches;

/** localStorage get/set that never throws. */
export const remember = (k, v) => {
  try {
    if (v !== undefined) localStorage.setItem(k, v);
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};

/** A ribbon button. keep: pressing it leaves the caret where it was. */
export function rbButton(icon, label, onclick, { big = false, cls = "", title = label, keep = true, pressed, keys = "" } = {}) {
  const el = h(`button.ed-doc-btn${big ? ".is-big" : ""}${cls}`, { type: "button", title, onclick, "aria-pressed": pressed === undefined ? null : String(pressed) },
    svgIcon(ICONS[icon] || ICONS.doc), h("span", label));
  // a shortcut (from shortcuts.js): in the tooltip and for assistive tech
  if (keys) labelKeys(el, keys, title);
  if (keep) el.addEventListener("mousedown", (e) => e.preventDefault());
  return el;
}

/**
 * A ribbon button that opens a menu ("Photo ▾"). items may be a function of the
 * button, for entries that open a box beside it. head: a line above the entries.
 */
export function rbMenu(icon, label, items, { title = label, head = "", big = true, cls = "" } = {}) {
  const button = rbButton(icon, `${label} ▾`, null, { big, keep: false, cls });
  const list = typeof items === "function" ? items(button) : items;
  const el = dropdown({ button, label: title, className: ".ed-doc-section-menu", head: head ? h("div.ed-sec-menu-head", head) : null, items: list });
  button.title = title;
  return el;
}

/** A captioned group of ribbon items. caption may be an element. */
export function rbGroup(caption, ...kids) {
  return h("div.ed-rb-group", { role: "group", "aria-label": typeof caption === "string" ? caption : "Group" },
    h("div.ed-rb-items", ...kids.filter(Boolean)), typeof caption === "string" ? h("span.ed-rb-caption", caption) : caption);
}

/**
 * @param {object} o
 * @param {Array<[string, string, Node[]]>} o.tabs  [key, label, groups]
 * @param {() => Element} o.host        the element that carries .is-ribbon-collapsed
 * @param {string} [o.storageKey]       remembers the open tab and the collapsed state
 * @param {string} [o.id]               prefix for ids, unique per page
 * @param {(key: string) => void} [o.onSelect]
 */
export function createRibbon({ tabs, host, storageKey = "", id = "ed-rb", onSelect = () => {} }) {
  let tab = (storageKey && remember(`${storageKey}-tab`)) || tabs[0][0];
  if (!tabs.some(([k]) => k === tab)) tab = tabs[0][0];
  const collapsed = () => host().classList.contains("is-ribbon-collapsed");
  const tabBtns = tabs.map(([k, label]) => h("button.ed-rb-tab", {
    type: "button", role: "tab", id: `${id}-tab-${k}`, "aria-controls": `${id}-panel-${k}`, "aria-selected": String(k === tab),
    onclick: () => (phone() && k === tab && !collapsed() ? toggle(false) : selectTab(k)),
    ondblclick: () => !phone() && toggle(),
  }, label));
  const panels = tabs.map(([k, , groups]) => h("div.ed-rb-panel", { role: "tabpanel", id: `${id}-panel-${k}`, "aria-labelledby": `${id}-tab-${k}`, hidden: k !== tab }, ...groups.filter(Boolean)));
  // buttons in the ribbon don't take the caret out of what's being edited
  panels.forEach((x) => x.addEventListener("mousedown", (e) => e.target.closest("button") && e.preventDefault()));
  const collapseBtn = rbButton("chevronUp", "Collapse ribbon", () => toggle(), { keep: false, cls: ".is-icon" });

  /** quiet: only switches; a collapsed ribbon stays collapsed. */
  function selectTab(k, quiet = false) {
    onSelect(k);
    tab = k;
    if (storageKey) remember(`${storageKey}-tab`, k);
    tabBtns.forEach((b, i) => b.setAttribute("aria-selected", String(tabs[i][0] === k)));
    panels.forEach((p, i) => (p.hidden = tabs[i][0] !== k));
    if (collapsed() && !quiet) toggle(true);
  }
  function toggle(show) {
    const hide = show === undefined ? !collapsed() : !show;
    host().classList.toggle("is-ribbon-collapsed", hide);
    if (storageKey && !phone()) remember(`${storageKey}-ribbon`, hide ? "collapsed" : "open");
    collapseBtn.replaceChildren(svgIcon(ICONS[hide ? "chevronDown" : "chevronUp"]), h("span", hide ? "Show ribbon" : "Collapse ribbon"));
    labelKeys(collapseBtn, "ribbon", hide ? "Show ribbon" : "Collapse ribbon");
  }
  const tablist = h("div.ed-rb-tabs", { role: "tablist", "aria-label": "Ribbon" }, ...tabBtns);
  tablist.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const step = e.key === "ArrowRight" ? 1 : -1;
    let j = tabs.findIndex(([k]) => k === tab);
    do j = (j + step + tabs.length) % tabs.length; while (tabBtns[j].hidden); // a page without tools of its own has no tab
    selectTab(tabs[j][0]);
    tabBtns[j].focus();
  });
  return {
    tablist,
    panels,
    body: h("div.ed-rb-body", ...panels),
    collapseBtn,
    selectTab,
    toggle,
    /** Opens or collapses the ribbon as remembered (phones: always open). */
    restore: () => toggle(phone() || !storageKey || remember(`${storageKey}-ribbon`) !== "collapsed"),
    get tab() { return tab; },
  };
}

/** A Word-style checkbox for a ribbon group such as View → Show. Returns [label, input]. */
export function rbCheck(label, onchange, checked = true) {
  const box = h("input", { type: "checkbox", checked, onchange: () => onchange(box.checked) });
  return [h("label.ed-rb-check", box, h("span", label)), box];
}

/**
 * Word's zoom for the status bar: − slider + and a typed percentage with presets.
 * 100% sits in the middle of the slider; 10% to 500%.
 * @param {object} o
 * @param {string} o.storageKey            remembers the zoom
 * @param {(z: number) => void} o.onChange
 * @param {Node[]} [o.extras]               buttons placed before the slider (fit, actual size)
 */
export function createZoom({ storageKey, onChange, extras = [] }) {
  const PRESETS = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4, 5];
  const clamp = (z) => Math.min(5, Math.max(0.1, Math.round(z * 100) / 100));
  let zoom = clamp(Number(remember(storageKey)) || 1);
  const toSlider = (z) => (z <= 1 ? ((z - 0.1) / 0.9) * 50 : 50 + ((z - 1) / 4) * 50);
  const fromSlider = (v) => (v <= 50 ? 0.1 + (v / 50) * 0.9 : 1 + ((v - 50) / 50) * 4);
  const range = h("input.ed-zoom-range", { type: "range", min: "0", max: "100", step: "any", "aria-label": "Zoom",
    oninput: () => set(Math.abs(range.value - 50) < 2 ? 1 : fromSlider(Number(range.value))) });
  const input = h("input.ed-zoom-input", { type: "text", inputmode: "numeric", "aria-label": "Zoom percentage, 10 to 500",
    onfocus: () => input.select(),
    onkeydown: (e) => {
      if (e.key === "Enter") { e.preventDefault(); const v = parseFloat(input.value); input.blur(); if (v > 0) set(v / 100); show(); }
      else if (e.key === "Escape") { e.stopPropagation(); input.blur(); }
      else if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); step(e.key === "ArrowUp" ? 1 : -1); input.select(); }
    },
    onblur: () => show() });
  const menu = dropdown({
    button: h("button.ed-zoom-more", { type: "button", title: "Zoom presets" }, svgIcon(ICONS.chevronDown)),
    label: "Zoom presets",
    className: ".ed-zoom-menu",
    items: [5, 4, 3, 2, 1.5, 1.25, 1, 0.75, 0.5, 0.25, 0.1].map((z) => ({ label: `${Math.round(z * 100)}%`, onclick: () => set(z) })),
  });
  const stepBtn = (dir, icon, label) => h("button.ed-zoom-step", { type: "button", title: label, "aria-label": label, onclick: () => step(dir) }, svgIcon(ICONS[icon]));
  const bar = h("span.ed-zoom", ...extras, extras.length ? h("span.ed-zoom-sep", { "aria-hidden": "true" }) : null,
    labelKeys(stepBtn(-1, "minus", "Zoom out"), "zoomOut"), range, labelKeys(stepBtn(1, "plus", "Zoom in"), "zoomIn"), h("span.ed-zoom-box", input, menu));
  function show() {
    range.value = String(toSlider(zoom));
    range.setAttribute("aria-valuetext", `${Math.round(zoom * 100)}%`);
    if (document.activeElement !== input) input.value = `${Math.round(zoom * 100)}%`;
  }
  function set(z) {
    zoom = clamp(z);
    remember(storageKey, String(zoom));
    show();
    onChange(zoom);
  }
  const step = (dir) => set(dir > 0 ? PRESETS.find((p) => p > zoom + 0.001) ?? 5 : [...PRESETS].reverse().find((p) => p < zoom - 0.001) ?? 0.1);
  show();
  return { bar, set, step, get value() { return zoom; } };
}
