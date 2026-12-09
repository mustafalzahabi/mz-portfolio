// ============================================================================
// RESUME EDITOR — opened from the Resume button while editing. Every section
// of the resume as forms on the left, the printable resume on the right,
// updating as you type. Phones switch between Edit and Preview.
// ============================================================================

import { h, svgIcon } from "../utils.js";
import { ICONS } from "../icons.js";
import { selectMenu } from "../ui.js";
import { renderResume, CURATED_THEMES } from "../resume/index.js";
import { prune, setPath } from "../editor-core.js";
import { ed, hooks, changed, renderPanel } from "./core.js";
import { normalizeConfig } from "../config.js";

let open = null;
const PAGE_WIDTH = 816;

export function openResumeEditor() {
  if (open) return;
  const prev = { root: ed.root, tab: ed.tab, onChange: hooks.onChange };
  const themeOf = () => ed.resume.meta?.theme || normalizeConfig(ed.resume.meta || {}).config.resume.theme || "even";
  const themes = CURATED_THEMES.some((t) => t.name === themeOf()) ? CURATED_THEMES : [...CURATED_THEMES, { name: themeOf(), label: themeOf() }];

  const slot = h("div", { id: "ed-panel" });
  const frame = h("iframe.ed-re-frame", { title: "Resume preview", sandbox: "allow-same-origin allow-modals" });
  const paper = h("div.ed-re-paper", frame);
  const status = h("p.ed-re-status", { role: "status", "aria-live": "polite" });
  const preview = h("section.ed-re-preview", { "aria-label": "Preview" }, status, paper);
  const form = h("section.ed-re-form", { "aria-label": "Edit" }, slot);

  const theme = selectMenu({
    options: themes.map((t) => ({ value: t.name, label: t.label })),
    value: themeOf(),
    onChange: (v) => {
      setPath(ed.resume, ["meta", "theme"], v);
      changed();
    },
  });
  theme.control.setAttribute("aria-label", "Resume theme");
  const print = h("button.btn.btn-ghost.ed-re-print", { type: "button", onclick: () => frame.contentWindow?.print() }, svgIcon(ICONS.print || ICONS.download), h("span", "Print / PDF"));
  // phones: one pane at a time
  const tabs = h("div.ed-re-tabs", { role: "tablist" }, ["Edit", "Preview"].map((label) =>
    h("button.ed-re-tab", { type: "button", role: "tab", "aria-selected": String(label === "Edit"), onclick: (e) => {
      for (const b of tabs.children) b.setAttribute("aria-selected", String(b === e.currentTarget));
      dialog.dataset.pane = label.toLowerCase();
      if (label === "Preview") fit();
    } }, label)));

  const dialog = h("dialog.ed-resume-editor", { "aria-label": "Resume editor", dataset: { pane: "edit" } },
    h("header.ed-re-head",
      h("h2.ed-re-title", svgIcon(ICONS.doc), "Resume"),
      tabs,
      h("div.ed-re-tools", theme, print,
        h("button.btn.btn-primary", { type: "button", onclick: () => dialog.close() }, "Done"))),
    h("div.ed-re-body", form, preview));

  // ---- preview: rendered with the chosen theme, scaled to fit ----
  function fit() {
    const avail = preview.clientWidth - 32;
    if (avail <= 0) return;
    const scale = Math.min(1, avail / PAGE_WIDTH);
    let height = 1056;
    try { height = Math.max(height, frame.contentDocument?.documentElement?.scrollHeight || 0); } catch { /* opaque */ }
    Object.assign(frame.style, { width: `${PAGE_WIDTH}px`, height: `${height}px`, transform: `scale(${scale})` });
    Object.assign(paper.style, { width: `${PAGE_WIDTH * scale}px`, height: `${height * scale}px` });
  }
  let token = 0;
  let timer = null;
  async function draw() {
    const mine = ++token;
    status.textContent = "Updating…";
    try {
      const r = await renderResume(prune(structuredClone(ed.resume)), themeOf());
      if (mine !== token) return;
      const y = (() => { try { return frame.contentWindow.scrollY; } catch { return 0; } })();
      frame.setAttribute("sandbox", r.native ? "allow-same-origin allow-modals" : "allow-modals");
      frame.srcdoc = r.html;
      frame.onload = () => { fit(); try { frame.contentWindow.scrollTo(0, y); } catch { /* opaque */ } };
      print.disabled = !r.native;
      status.textContent = r.notice || "";
    } catch {
      if (mine === token) status.textContent = "The preview couldn't be drawn.";
    }
  }
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(draw, 450);
  };
  const ro = new ResizeObserver(fit);
  ro.observe(preview);

  hooks.onChange = () => {
    prev.onChange();
    later();
  };
  dialog.addEventListener("close", () => {
    clearTimeout(timer);
    ro.disconnect();
    hooks.onChange = prev.onChange;
    ed.root = prev.root;
    ed.tab = prev.tab;
    dialog.remove();
    open = null;
  });

  document.body.appendChild(dialog);
  dialog.showModal();
  open = dialog;
  ed.root = dialog;
  ed.tab = "resume";
  ed.open.add("basics");
  renderPanel();
  draw();
  requestAnimationFrame(() => slot.querySelector("input, textarea")?.focus({ preventScroll: true }));
}
