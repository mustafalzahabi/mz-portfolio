// ============================================================================
// EDITING, LOADED WHEN NEEDED — the app talks to the editor only through this
// file. Visitors never download scripts/edit/ (about 40% of the code): it's
// loaded for the owner of the portfolio on screen, on the "Try it" page, and
// when someone opens a resume (the same window, read-only).
// Never import scripts/edit/ from code that visitors load: private/tools/check.mjs
// (visitorSize) fails if anything does.
// ============================================================================

import { storage } from "./storage.js";
import { isEditUrl, parsePath } from "./router.js";
import { editorStyles } from "./styles.js";
import { toast } from "./utils.js";

const EMBEDDED = typeof window !== "undefined" && window.self !== window.top;

let api = null; // see setupEditing in edit/mode.js
let mode = null; // edit/mode.js, once loaded
let loading = null;

function load() {
  loading ||= Promise.all([import("./edit/mode.js"), editorStyles()]).then(([m]) => {
    m.setupEditing(api);
    mode = m;
    return m;
  }).catch((e) => {
    loading = null; // offline, perhaps: the next page tries again
    throw e;
  });
  return loading;
}

/** Whether the portfolio on screen can be edited by whoever is looking at it. */
function canEdit() {
  const vm = api?.state.vm;
  if (!vm || EMBEDDED) return false;
  return vm.source.type === "preview" || Boolean(storage()?.owns(vm.source));
}

export function setupEditing(appApi) {
  api = appApi;
  // Back to the page as it was before editing: must run before the app routes
  addEventListener("popstate", () => mode?.leaveIfLeft());
  // Straight to an edit page: fetch the editor alongside the portfolio
  if (!EMBEDDED && (isEditUrl() || parsePath().view === "edit")) load().catch(() => {});
}

export const isEditing = () => mode?.isEditing() ?? false;
export const leaveEditing = () => mode?.leaveEditing();
export const canEditResume = canEdit;

/** After every portfolio render: the Edit button, or edit mode. */
export function afterRender() {
  if (mode) mode.afterRender();
  else if (canEdit()) load().then((m) => m.afterRender(), () => isEditUrl() && toast("The editor couldn't load. Check your connection and reload.", "error"));
}

/** /edit: goes to your own portfolio in edit mode (or a blank one to try). */
export async function routeEdit(go, target) {
  const from = location.href;
  const m = await load();
  if (location.href === from) await m.routeEdit(go, target);
}

export const editResume = () => load().then((m) => m.editResume());
export const setResumeTheme = (name) => load().then((m) => m.setResumeTheme(name));

/** The resume window, for reading: { openResumeViewer, resumeEditorOpen }. */
export const loadResumeViewer = () => Promise.all([import("./edit/resume-editor.js"), editorStyles()]).then(([m]) => m);
