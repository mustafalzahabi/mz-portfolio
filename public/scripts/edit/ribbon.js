// ============================================================================
// RIBBON — the Word-style toolbar shared by the resume editor, the tab editor
// and the post editor: tabs of grouped buttons, one big button and stacked
// small ones per group, collapsible. On phones (styles/edit.css) the tabs sit
// at the bottom and tapping the open tab again tucks its tools away.
// ============================================================================

import { h, svgIcon } from "../utils.js";
import { ICONS } from "../icons.js";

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
export function rbButton(icon, label, onclick, { big = false, cls = "", title = label, keep = true, pressed } = {}) {
  const el = h(`button.ed-doc-btn${big ? ".is-big" : ""}${cls}`, { type: "button", title, onclick, "aria-pressed": pressed === undefined ? null : String(pressed) },
    svgIcon(ICONS[icon] || ICONS.doc), h("span", label));
  if (keep) el.addEventListener("mousedown", (e) => e.preventDefault());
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

  function selectTab(k) {
    onSelect(k);
    tab = k;
    if (storageKey) remember(`${storageKey}-tab`, k);
    tabBtns.forEach((b, i) => b.setAttribute("aria-selected", String(tabs[i][0] === k)));
    panels.forEach((p, i) => (p.hidden = tabs[i][0] !== k));
    if (collapsed()) toggle(true);
  }
  function toggle(show) {
    const hide = show === undefined ? !collapsed() : !show;
    host().classList.toggle("is-ribbon-collapsed", hide);
    if (storageKey && !phone()) remember(`${storageKey}-ribbon`, hide ? "collapsed" : "open");
    collapseBtn.replaceChildren(svgIcon(ICONS[hide ? "chevronDown" : "chevronUp"]), h("span", hide ? "Show ribbon" : "Collapse ribbon"));
    collapseBtn.title = hide ? "Show ribbon" : "Collapse ribbon";
  }
  const tablist = h("div.ed-rb-tabs", { role: "tablist", "aria-label": "Ribbon" }, ...tabBtns);
  tablist.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const i = tabs.findIndex(([k]) => k === tab);
    const j = (i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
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
