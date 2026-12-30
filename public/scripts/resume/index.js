// ============================================================================
// RESUME RENDERING — native JSON Resume themes (resume/themes/*), with
// jsonresume.org's own rendering for the others. The window that shows it is
// edit/resume-editor.js.
// ============================================================================

import { normalizeThemeName } from "./helpers.js";
import { isOfficialTheme, themeLabel } from "./official-themes.js";

// ============================================================================
// THEMES
// ============================================================================

export const CURATED_THEMES = [
  { name: "even", label: "Even" },
  { name: "elegant", label: "Elegant" },
  { name: "flat", label: "Flat" },
  { name: "kendall", label: "Kendall" },
  { name: "stackoverflow", label: "Stack Overflow" },
  { name: "macchiato", label: "Macchiato" },
  { name: "onepage", label: "One Page" },
  { name: "professional", label: "Professional" },
];

/** This site's own look: the page the resume editor shows. */
export const OWN_THEME = { name: "portfolio", label: "mz-portfolio Default" };

const PORTED = new Set(CURATED_THEMES.map((theme) => theme.name));
const REGISTRY = "https://jsonresume.org/@";
const REMOTE_TIMEOUT_MS = 10000;
const remoteCache = new Map(); // "login|theme" → html, for this visit

async function renderNative(resume, name) {
  const module = await import(`./themes/${name}.js`);
  return module.default.render(resume);
}

/**
 * The official rendering, by jsonresume.org, of the resume a GitHub user has
 * published (their public resume.json gist). Only published resumes can be
 * rendered there: the registry reads them itself.
 */
async function renderOfficial(login, name) {
  const key = `${login}|${name}`;
  if (remoteCache.has(key)) return remoteCache.get(key);
  if (typeof fetch !== "function") return "";
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), REMOTE_TIMEOUT_MS) : null;
  try {
    // an unknown theme answers with a redirect: that's a miss, not a page
    const response = await fetch(`${REGISTRY}${encodeURIComponent(login)}?theme=${encodeURIComponent(name)}`, { redirect: "error", signal: controller?.signal });
    if (!response.ok) return "";
    const html = (await response.text()).trim();
    if (html) remoteCache.set(key, html);
    return html;
  } catch (error) {
    console.warn(`[resume] Official theme "${name}" failed:`, error);
    return "";
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Renders a resume with the given theme.
 * - "portfolio": this site's own look.
 * - official: { login } (a resume published as a GitHub gist) → the registry's
 *   own rendering; otherwise our port of that theme when there is one.
 * - anything else: our own look, with a notice saying why.
 * @param {{ login?: string }} [o] login: the GitHub user whose published resume this is
 * @returns {Promise<{html: string, theme: string, native: boolean, official?: boolean, notice?: string}>}
 */
export async function renderResume(resume, themeName, { login = "" } = {}) {
  const name = normalizeThemeName(themeName) || OWN_THEME.name;
  if (name === OWN_THEME.name) return { html: await renderNative(resume, OWN_THEME.name), theme: name, native: true, notice: "" };
  if (login && isOfficialTheme(name)) {
    const html = await renderOfficial(login, name);
    if (html) return { html, theme: name, native: true, official: true, notice: "" };
  }
  if (PORTED.has(name)) return { html: await renderNative(resume, name), theme: name, native: true, notice: "" };
  const why = isOfficialTheme(name)
    ? login
      ? `jsonresume.org didn't answer for "${themeLabel(name)}", so it's shown in this site's look.`
      : `"${themeLabel(name)}" is drawn by jsonresume.org from resumes published on GitHub; until then it's shown in this site's look.`
    : `There's no theme called "${name}", so it's shown in this site's look.`;
  return { html: await renderNative(resume, OWN_THEME.name), theme: OWN_THEME.name, native: true, notice: why };
}
