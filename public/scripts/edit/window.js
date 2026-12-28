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
import { createRibbon, rbButton, rbCheck, remember, phone } from "./ribbon.js";
import { dropdown } from "../account.js";
import { showShortcuts, shortcutFor, singleKeysOn, inText } from "./shortcuts.js";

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
 * @param {string} [o.keys]              which editor it is, for the shortcuts window ("resume", "post"…)
 * @param {boolean} [o.escCloses]        Esc closes it (a viewer); editors only close from their ×
 */
export function createDocWindow({ app, icon = "doc", label = app, tag = "dialog", cls = "", nav = null, keys = "portfolio", escCloses = false }) {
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

  // ---------- the mode switch: in the title bar, so it's in reach whatever ribbon tab is open ----------
  const modeSlot = h("span.ed-modes-slot");
  const compactSlot = h("span.ed-modes-slot");
  let modeSet = null;
  /**
   * One segment per mode (Edit · Preview; Write · Markdown · HTML · Preview…), the current one
   * lit; on phones "Post · Write ▾" in the top bar. Calling it again replaces the modes; null removes them.
   * @param {object|null} o
   * @param {Array<{key: string, label: string, icon: string, title?: string}>} o.options
   * @param {string} o.value
   * @param {(key: string) => void} o.onChange
   */
  function modes(o) {
    modeSlot.replaceChildren();
    compactSlot.replaceChildren();
    modeSet = null;
    if (!o) return null;
    const { options, onChange } = o;
    let value = o.value;
    const off = new Set();
    const seg = options.map((m) => h("button.ed-mode", {
      type: "button", role: "radio", "aria-label": m.label, title: m.title || m.label, dataset: { mode: m.key },
      onclick: () => pick(m.key),
    }, svgIcon(ICONS[m.icon]), h("span", m.label)));
    const group = h("div.ed-modes", { role: "radiogroup", "aria-label": "Mode" }, ...seg);
    // arrows move between modes, as in any radio group
    group.addEventListener("keydown", (e) => {
      if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
      e.preventDefault();
      const live = options.filter((m) => !off.has(m.key));
      const i = live.findIndex((m) => m.key === value);
      const next = live[(i + (e.key === "ArrowRight" ? 1 : -1) + live.length) % live.length];
      pick(next.key);
      seg[options.indexOf(next)].focus();
    });
    const compactLabel = h("span");
    const compactBtn = h("button.ed-modes-compact", { type: "button", title: "Mode" }, compactLabel);
    const menu = dropdown({
      button: compactBtn,
      label: "Mode",
      className: ".ed-post-status-menu.ed-modes-menu",
      items: options.map((m) => ({ label: h("span.ed-size-item", { dataset: { v: m.key } }, h("strong", m.label), m.title ? h("small", m.title) : null), icon: m.icon, onclick: () => pick(m.key) })),
    });
    const big = options.map((m) => rbButton(m.icon, m.label, () => pick(m.key), { big: true, keep: false, title: m.title || m.label }));
    function pick(k) {
      if (off.has(k) || k === value) return;
      onChange(k);
    }
    function show() {
      options.forEach((m, i) => {
        const on = m.key === value;
        seg[i].setAttribute("aria-checked", String(on));
        seg[i].tabIndex = on ? 0 : -1;
        seg[i].disabled = off.has(m.key);
        big[i].setAttribute("aria-pressed", String(on));
        big[i].disabled = off.has(m.key);
        menu.querySelector(`.ed-size-item[data-v="${m.key}"]`)?.closest(".account-item")?.classList.toggle("is-current", on);
        const item = menu.querySelector(`.ed-size-item[data-v="${m.key}"]`)?.closest(".account-item");
        if (item) item.disabled = off.has(m.key);
      });
      compactLabel.textContent = `${options.find((m) => m.key === value)?.label || ""} ▾`;
    }
    modeSlot.append(group);
    compactSlot.append(menu);
    show();
    modeSet = {
      /** The mode now shown (the editor changed it). */
      set(k) { value = k; show(); },
      /** Modes that can't be used right now (a web address has no text to switch). */
      disable(keys = []) { off.clear(); keys.forEach((k) => off.add(k)); show(); },
      /** The same choice as big ribbon buttons, for View → Mode. */
      buttons: () => big,
      get value() { return value; },
    };
    return modeSet;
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
    modes,
    get modeSet() { return modeSet; },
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
     * @param {object} [o.back]        { label: "Portfolio", title?, onclick? } the editor this one opened from (default: closes)
     * @param {Node[]} [o.status]      status bar items; a null makes the gap between left and right
     * @param {Node[]} [o.extra]       anything else the window holds
     * @param {object} [o.attrs]       attributes for the window element
     */
    build({ actions = [], back = null, close = null, navEl = null, rail = [], panel = [], canvas = null, status = [], extra = [], attrs = {} }) {
      // × on the right closes the editor altogether; ‹ on the left goes back to the editor this one opened from
      const closeBtn = close ? h("button.ed-doc-btn.is-icon.ed-doc-close", {
        type: "button", title: close.label, "aria-label": close.label, onclick: () => (close.onclick ? close.onclick() : el.close()),
      }, svgIcon(ICONS.close)) : null;
      const backBtn = back ? h("button.ed-doc-btn.ed-doc-back", {
        type: "button", title: back.title || `Back to ${back.label.toLowerCase()}`, "aria-label": back.title || `Back to ${back.label.toLowerCase()}`,
        onclick: () => (back.onclick ? back.onclick() : el.close()),
      }, svgIcon(ICONS.chevronLeft), h("span", back.label)) : null;
      const header = h("header.ed-doc-ribbon",
        h("div.ed-rb-bar", backBtn, h("div.ed-doc-brand", h("strong.ed-doc-app", svgIcon(ICONS[icon] || ICONS.doc), h("span", app)), compactSlot), navTopBtn, rb.tablist, h("span.ed-rb-spacer"), modeSlot, ...actions.filter(Boolean), rb.collapseBtn, closeBtn),
        rb.body);
      const navPane = navEl || (nav ? h("nav.ed-doc-nav", { "aria-label": navLabel }, h("div.ed-doc-rail", railBtn, ...rail), h("div.ed-doc-nav-panel", { id: nav.id }, ...panel)) : null);
      const statusBar = h("footer.ed-doc-status", ...status.map((x) => x ?? h("span.ed-rb-spacer")));
      el = h(`${tag}.ed-doc${cls}${nav ? ".is-nav-hidden" : ""}`, { "aria-label": label, ...attrs }, header, h("div.ed-doc-body", navPane, canvas), statusBar, ...extra);
      if (tag === "dialog") {
        // the same keys in every editor window: Ctrl+/ (or ?) the shortcuts, Ctrl+F1 the ribbon;
        // Esc closes the menu or box you're in, never the editor (its × does)
        el.addEventListener("keydown", (e) => {
          const id = shortcutFor(e, ["help", "ribbon"]);
          if (id === "help" && (e.key !== "?" || (singleKeysOn() && !inText(e.target)))) {
            e.preventDefault();
            showShortcuts(keys);
          } else if (id === "ribbon") {
            e.preventDefault();
            toggleRibbon();
          } else if (e.key === "Escape" && !escCloses) e.preventDefault();
        });
        el.addEventListener("cancel", (e) => !escCloses && e.preventDefault());
      }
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
