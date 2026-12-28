// ============================================================================
// EDITOR WINDOW — the frame every editor shares, laid out like Word:
//   title bar   the app's name, the ribbon's tabs, the save state, the main
//               action (Publish, Save…), collapse and close
//   ribbon      tabs of grouped buttons (ribbon.js)
//   navigation  a rail with the toggle, the list unfolding beside it; on phones
//               a drawer opened from the top bar
//   canvas      what's edited
//   status bar  where you are, counts, zoom
// The resume, post, tab and portfolio editors differ only in what they put in
// it. View → Show (Navigation pane, Ribbon) comes with it.
//
//   const win = createDocWindow({ app: "Post", icon: "blog", nav: { id, key } });
//   const rb = win.ribbon({ id, storageKey, tabs: [... rbGroup("Show", ...win.show) ...] });
//   const el = win.build({ actions: [win.saveState, saveBtn], close: {...}, panel: [...], canvas, status: [...] });
//   document.body.append(el); win.restore(); el.showModal();
// ============================================================================

import { h, svgIcon } from "../utils.js";
import { ICONS } from "../icons.js";
import { createRibbon, rbCheck, remember, phone } from "./ribbon.js";

/**
 * @param {object} o
 * @param {string} o.app                 the window's name in the title bar
 * @param {string} [o.icon]              its icon
 * @param {string} [o.label]             the window's accessible name
 * @param {string} [o.tag]               "dialog" (a window over the page) or "div" (around the live page)
 * @param {string} [o.cls]               extra classes, e.g. ".ed-post-doc"
 * @param {object} [o.nav]               the navigation pane
 * @param {string} o.nav.id              the panel's id
 * @param {string} [o.nav.key]           remembers whether it's open
 * @param {string} [o.nav.label]         "Sections"
 * @param {string} [o.nav.topLabel]      the phone top-bar button's name
 * @param {(e: Event) => void} [o.nav.railClick]  the rail toggle's own action (desktop)
 * @param {(open: boolean) => void} [o.nav.onToggle]
 */
export function createDocWindow({ app, icon = "doc", label = app, tag = "dialog", cls = "", nav = null }) {
  let el = null;
  let rb = null;
  const navLabel = nav?.label || "Sections";

  const navTopBtn = nav ? h("button.ed-doc-navbtn", {
    type: "button", title: nav.topLabel || navLabel, "aria-label": nav.topLabel || navLabel, "aria-controls": nav.id, "aria-expanded": "false",
    onclick: () => toggleNav(),
  }, svgIcon(ICONS.list)) : null;
  const railBtn = nav ? h("button.ed-doc-rail-toggle", {
    type: "button", title: navLabel, "aria-label": navLabel, "aria-controls": nav.id,
    onclick: (e) => (nav.railClick && !phone() ? nav.railClick(e) : toggleNav()),
  }, svgIcon(ICONS.bookmark)) : null;
  const [navCheck, navBox] = nav ? rbCheck("Navigation pane", (on) => toggleNav(on)) : [null, null];
  const [ribbonCheck, ribbonBox] = rbCheck("Ribbon", (on) => toggleRibbon(on));

  const navOpen = () => !!el && !el.classList.contains("is-nav-hidden");
  function toggleNav(show) {
    if (!el || !nav) return;
    const hidden = show === undefined ? navOpen() : !show;
    el.classList.toggle("is-nav-hidden", hidden);
    if (nav.key && !phone()) remember(nav.key, hidden ? "hidden" : "shown");
    navBox.checked = !hidden;
    navTopBtn.setAttribute("aria-expanded", String(!hidden));
    railBtn.setAttribute("aria-expanded", String(!hidden));
    if (!nav.railClick) railBtn.setAttribute("aria-pressed", String(!hidden));
    nav.onToggle?.(!hidden);
  }
  function toggleRibbon(show) {
    rb?.toggle(show);
    // the box shows only while the ribbon does, so it reads checked next time
    requestAnimationFrame(() => (ribbonBox.checked = true));
  }

  // the save state, in the title bar: "Published", "Draft saved · not published"…
  const saveState = h("span.ed-doc-save", { role: "status", "aria-live": "polite" });
  const showSave = (text, tone = "") => {
    saveState.textContent = text;
    saveState.dataset.tone = tone;
  };

  return {
    navTopBtn,
    railBtn,
    navCheck,
    navBox,
    ribbonCheck,
    ribbonBox,
    /** View → Show: the checkboxes for the navigation pane and the ribbon. */
    get show() { return [navCheck, ribbonCheck].filter(Boolean); },
    saveState,
    showSave,
    toggleNav,
    toggleRibbon,
    navOpen,
    get el() { return el; },
    get rb() { return rb; },

    /** The ribbon (createRibbon), shown and collapsed in this window. */
    ribbon(o) {
      rb = createRibbon({ ...o, host: () => el });
      return rb;
    },

    /**
     * Puts the window together. Returns its element.
     * @param {object} o
     * @param {Node[]} [o.actions]     title bar, after the tabs: save state, the main button…
     * @param {{label: string, onclick?: () => void}} [o.close]
     * @param {Node} [o.navEl]         a navigation pane built by the editor (else rail + panel)
     * @param {Node[]} [o.rail]        more rail buttons, under the toggle
     * @param {Node[]} [o.panel]       the navigation panel's content
     * @param {Node} [o.canvas]        main.ed-doc-canvas (none: the live page shows through)
     * @param {Node[]} [o.status]      status bar items; a null makes the gap between left and right
     * @param {Node[]} [o.extra]       anything else the window holds
     * @param {object} [o.attrs]       attributes for the window element
     */
    build({ actions = [], close = null, navEl = null, rail = [], panel = [], canvas = null, status = [], extra = [], attrs = {} }) {
      const closeBtn = close ? h("button.ed-doc-btn.is-icon.ed-doc-close", {
        type: "button", title: close.label, "aria-label": close.label, onclick: () => (close.onclick ? close.onclick() : el.close()),
      }, svgIcon(ICONS.close)) : null;
      const header = h("header.ed-doc-ribbon",
        h("div.ed-rb-bar", h("strong.ed-doc-app", svgIcon(ICONS[icon] || ICONS.doc), h("span", app)), navTopBtn, rb.tablist, h("span.ed-rb-spacer"), ...actions.filter(Boolean), rb.collapseBtn, closeBtn),
        rb.body);
      const navPane = navEl || (nav ? h("nav.ed-doc-nav", { "aria-label": navLabel }, h("div.ed-doc-rail", railBtn, ...rail), h("div.ed-doc-nav-panel", { id: nav.id }, ...panel)) : null);
      const statusBar = h("footer.ed-doc-status", ...status.map((x) => x ?? h("span.ed-rb-spacer")));
      el = h(`${tag}.ed-doc${cls}${nav ? ".is-nav-hidden" : ""}`, { "aria-label": label, ...attrs }, header, h("div.ed-doc-body", navPane, canvas), statusBar, ...extra);
      // phones: the drawer closes when you tap the page
      canvas?.addEventListener("pointerdown", () => phone() && navOpen() && toggleNav(false));
      return el;
    },

    /** Once the window is on the page: the ribbon and the pane as they were left (phones: pane closed). */
    restore({ navDefault = true } = {}) {
      rb?.restore();
      const kept = nav?.key ? remember(nav.key) : null;
      if (nav) toggleNav(!phone() && (kept ? kept !== "hidden" : navDefault));
    },
  };
}
