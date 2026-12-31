// ============================================================================
// THEME: portfolio
// This site's own resume look: the same page the resume editor shows (serif,
// a quiet accent rule under each section, dates to the right), in the
// portfolio's accent color. Built from the same section definitions as the
// editor, so what you type is laid out exactly where it appears here.
// ============================================================================

import { escapeHtml as esc, safeUrl } from "../helpers.js";
import { SECTIONS } from "../../template.js";
import { onRequestOf } from "../../contact.js";

const INLINE = new Set(["keywords", "roles", "courses"]);

/** A hex color from the resume's portfolio config, or the fallback. */
function color(resume, token, fallback) {
  let c = resume?.meta?.["mz-portfolio-config"];
  if (Array.isArray(c)) c = c[0];
  const v = c?.colors?.[token];
  return typeof v === "string" && /^#[0-9a-f]{3,8}$/i.test(v) ? v : fallback;
}

const link = (url, label = url) => {
  const href = safeUrl(url);
  return href ? `<a href="${esc(href)}">${esc(String(label).replace(/^https?:\/\//, ""))}</a>` : esc(label);
};
const date = (v) => (v ? esc(String(v)) : "");
const para = (v) => (v ? `<p class="para">${esc(v).replace(/\n/g, "<br>")}</p>` : "");

function entry(s, item) {
  const texts = s.fields.filter(([, , k]) => k === "text");
  const [primary, second, ...rest] = texts;
  const urls = s.fields.filter(([k, , kind]) => kind === "url" && k !== "image");
  const dates = s.fields.filter(([, , k]) => k === "date");
  const paras = s.fields.filter(([, , k]) => k === "textarea");
  const lists = s.fields.filter(([, , k]) => k === "list");
  const val = (k) => (item?.[k] == null ? "" : String(item[k]).trim());

  const title = [primary && val(primary[0]) ? `<strong>${esc(val(primary[0]))}</strong>` : "", second && val(second[0]) ? esc(val(second[0])) : ""].filter(Boolean).join(" — ");
  const start = dates[0] ? val(dates[0][0]) : "";
  const end = dates[1] ? val(dates[1][0]) : "";
  const when = start || end ? `${date(start)}${dates[1] ? ` – ${end ? date(end) : start ? "Present" : ""}` : ""}` : "";
  const meta = [...rest.map(([k]) => val(k)).filter(Boolean).map(esc), ...urls.map(([k]) => val(k)).filter(Boolean).map((u) => link(u))];
  const body = [
    ...paras.map(([k]) => para(val(k))),
    ...lists.map(([k, label]) => {
      const items = (Array.isArray(item?.[k]) ? item[k] : []).map((x) => String(x).trim()).filter(Boolean);
      if (!items.length) return "";
      return INLINE.has(k) ? `<p class="inline"><span class="label">${esc(label)}:</span> ${items.map(esc).join(", ")}</p>` : `<ul>${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
    }),
  ].join("");
  return `<div class="entry"><div class="entry-head"><div class="entry-title">${title}</div>${when ? `<div class="dates">${when}</div>` : ""}</div>${meta.length ? `<div class="meta">${meta.join('<span class="sep"></span>')}</div>` : ""}${body}</div>`;
}

function render(resume = {}) {
  const b = resume.basics || {};
  // without colors of its own: the site's defaults (--accent and --core in style.css)
  const accent = color(resume, "accent", "#2f5d62");
  const ink = color(resume, "core", "#1f1d1a");
  const loc = [b.location?.city, b.location?.region, b.location?.countryCode].filter(Boolean).map(esc).join(", ");
  const asked = onRequestOf(resume);
  const contact = [b.email ? `<a href="mailto:${esc(b.email)}">${esc(b.email)}</a>` : asked.includes("email") ? "Email on request" : "", b.phone ? esc(b.phone) : asked.includes("phone") ? "Phone on request" : "", b.url ? link(b.url) : "", loc].filter(Boolean);
  const profiles = (b.profiles || []).filter((p) => p?.url || p?.username).map((p) => `${p.network ? `${esc(p.network)}: ` : ""}${p.url ? link(p.url) : esc(p.username)}`);
  const sections = SECTIONS.filter((s) => Array.isArray(resume[s.key]) && resume[s.key].length)
    .map((s) => `<section><h2>${esc(s.label)}</h2>${resume[s.key].map((i) => entry(s, i)).join("")}</section>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(b.name || "Resume")}</title><style>
:root { --ink: ${ink}; --accent: ${accent}; --muted: color-mix(in oklab, var(--ink) 62%, #fff); --line: color-mix(in oklab, var(--ink) 16%, #fff); }
* { box-sizing: border-box; }
html { background: #fff; }
body { margin: 0 auto; max-width: 816px; padding: 64px 72px; color: var(--ink); font: 15px/1.5 Georgia, "Times New Roman", serif; }
a { color: color-mix(in oklab, var(--accent) 75%, #000); text-decoration: none; }
h1 { margin: 0; font-size: 2.3rem; line-height: 1.15; letter-spacing: -0.01em; }
.title { margin: 0.2rem 0 0.8rem; font-size: 1.15rem; color: color-mix(in oklab, var(--accent) 85%, #000); }
.contact { margin: 0.15rem 0; font: 0.9rem/1.6 system-ui, sans-serif; color: var(--muted); }
.sep { display: inline-block; width: 3px; height: 3px; margin: 0 0.55em; border-radius: 50%; background: currentColor; vertical-align: middle; opacity: 0.6; }
.summary { margin: 1rem 0 0; }
h2 { margin: 1.8rem 0 0.7rem; padding-bottom: 0.35rem; border-bottom: 1.5px solid var(--ink); font: 600 0.82rem/1.2 system-ui, sans-serif; letter-spacing: 0.16em; text-transform: uppercase; }
.entry { margin: 0 0 0.95rem; break-inside: avoid; }
.entry-head { display: flex; justify-content: space-between; gap: 1rem; align-items: baseline; }
.dates { flex: none; font: 0.85rem system-ui, sans-serif; color: var(--muted); white-space: nowrap; }
.meta { font: 0.85rem system-ui, sans-serif; color: var(--muted); }
.para { margin: 0.3rem 0 0; }
ul { margin: 0.3rem 0 0; padding-left: 1.2rem; }
li { margin: 0.1rem 0; }
.inline { margin: 0.3rem 0 0; }
.label { font-weight: 600; }
@media (max-width: 640px) { body { padding: 32px 22px; } .entry-head { flex-direction: column; gap: 0; } }
@media print { body { padding: 0; } @page { margin: 16mm; } }
</style></head><body>
<header><h1>${esc(b.name || "")}</h1>${b.label ? `<p class="title">${esc(b.label)}</p>` : ""}${contact.length ? `<p class="contact">${contact.join('<span class="sep"></span>')}</p>` : ""}${profiles.length ? `<p class="contact">${profiles.join('<span class="sep"></span>')}</p>` : ""}${b.summary ? `<p class="summary">${esc(b.summary).replace(/\n/g, "<br>")}</p>` : ""}</header>
${sections}
</body></html>`;
}

export default { name: "portfolio", label: "mz-portfolio Default", render };
