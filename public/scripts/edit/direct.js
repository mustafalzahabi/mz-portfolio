// ============================================================================
// DIRECT EDITING — everything is edited where it's shown, never in a panel.
// Text is typed in place (inline.js). What isn't plain text on the page sits
// in a small strip right inside its card: dates, links, locations, lists as
// chips. Images (photo, banner, project images) take a dropped file where they
// are and have their menu on them; the photo is cropped in place.
// ============================================================================

import { h, svgIcon, toast } from "../utils.js";
import { ICONS } from "../icons.js";
import { getPath, setPath, validateField } from "../editor-core.js";
import { dropdown } from "../account.js";
import { editPopover } from "./popover.js";
import { ed, changed, uploadImage, githubForPreview } from "./core.js";
import { editInPlace } from "./inline.js";
import { attachDatePicker } from "./datepicker.js";

const ACCEPT = "image/png,image/jpeg,image/webp,image/gif,image/avif";

// ---------------------------------------------------------------------------
// Small inputs and chip lists
// ---------------------------------------------------------------------------

/** One compact input bound to a resume path (commits on change). */
export function stripInput(path, [key, label, kind = "text", placeholder = ""], { onCommit = () => changed() } = {}) {
  const type = kind === "email" ? "email" : kind === "tel" ? "tel" : kind === "url" ? "url" : "text";
  const input = h("input.ed-strip-input", {
    type, placeholder: placeholder || label, "aria-label": label, title: label,
    inputmode: kind === "date" ? "numeric" : null, spellcheck: kind === "text" ? "true" : "false",
  });
  input.value = String(getPath(ed.resume, path) ?? "");
  input.dataset.kind = kind;
  const size = () => (input.size = Math.max(6, Math.min(36, (input.value || input.placeholder).length + 1)));
  size();
  input.addEventListener("input", size);
  input.addEventListener("change", () => {
    const v = input.value.trim();
    const err = validateField(kind, v);
    input.setAttribute("aria-invalid", err ? "true" : "false");
    if (err) return toast(err, "error");
    setPath(ed.resume, path, v);
    onCommit();
  });
  input.addEventListener("keydown", (e) => e.key === "Enter" && input.blur());
  if (kind === "date") attachDatePicker(input, { present: key === "endDate" });
  return h("label.ed-strip-field", { "data-key": key }, h("span.ed-strip-label", label), svgIcon(ICONS[fieldIcon(key, kind)]), input);
}

/** The icon in front of a detail still to fill in (Website, Location, Score…). */
function fieldIcon(key, kind) {
  return { url: "link", image: "image", location: "pin", email: "mail", phone: "phone", score: "star", fluency: "zap", level: "zap",
    type: "tag", area: "doc", studyType: "doc", keywords: "tag", courses: "list", roles: "user", highlights: "list" }[key]
    || { date: "clock", url: "link", email: "mail", tel: "phone", list: "tag", textarea: "doc" }[kind] || "pencil";
}

/** Dates typed where they're shown: one date, or a start – end range (empty end = present). */
export function inlineDates(el, basePath, keys) {
  const input = (key, placeholder) => {
    const i = h("input.ed-date-input", { type: "text", inputmode: "numeric", placeholder, "aria-label": key === "endDate" ? "End date (empty = present)" : key === "startDate" ? "Start date" : "Date", title: "YYYY, YYYY-MM or YYYY-MM-DD" });
    i.value = String(getPath(ed.resume, [...basePath, key]) ?? "");
    i.size = 8;
    i.addEventListener("change", () => {
      const v = i.value.trim();
      const err = validateField("date", v);
      i.setAttribute("aria-invalid", err ? "true" : "false");
      if (err) return toast(err, "error");
      setPath(ed.resume, [...basePath, key], v);
      changed();
    });
    i.addEventListener("keydown", (e) => e.key === "Enter" && i.blur());
    attachDatePicker(i, { present: key === "endDate" });
    return i;
  };
  const parts = keys.length === 2
    ? [input(keys[0], "YYYY-MM"), h("span.ed-date-sep", "–"), input(keys[1], "Present")]
    : [input(keys[0], "YYYY-MM")];
  el.classList.add("ed-dates");
  el.replaceChildren(...parts);
}

/** A list of short values as chips bound to a resume path: × removes, typing + Enter adds. */
export function chipList(path, opts = {}) {
  return chips(() => getPath(ed.resume, path), (v) => {
    setPath(ed.resume, path, v);
    changed();
  }, opts);
}

/** Chips over any list: get() returns it, set(next) stores it. */
export function chips(get, set, { label, placeholder = "Add…" } = {}) {
  const list = () => (Array.isArray(get()) ? get() : []);
  const box = h("div.ed-chips", { role: "group", "aria-label": label || "List" });
  const draw = () => {
    const input = h("input.ed-chip-input", { type: "text", placeholder, "aria-label": `Add to ${label || "the list"}` });
    input.addEventListener("keydown", (e) => {
      if ((e.key === "Enter" || e.key === ",") && input.value.trim()) {
        e.preventDefault();
        set([...list(), ...input.value.split(",").map((s) => s.trim()).filter(Boolean)]);
        draw();
        box.querySelector(".ed-chip-input")?.focus();
      } else if (e.key === "Backspace" && !input.value && list().length) {
        set(list().slice(0, -1));
        draw();
        box.querySelector(".ed-chip-input")?.focus();
      }
    });
    box.replaceChildren(...[
      label ? h("span.ed-strip-label", label) : null,
      ...list().map((v, i) => h("span.ed-chip", h("span", String(v)),
        h("button.ed-chip-x", { type: "button", "aria-label": `Remove ${v}`, title: "Remove", onclick: () => {
          const next = list().slice();
          next.splice(i, 1);
          set(next);
          draw();
        } }, svgIcon(ICONS.close)))),
      input,
    ].filter(Boolean));
  };
  draw();
  return box;
}

/**
 * The strip of everything in an item that isn't typed on the page already.
 * `fields` are SECTIONS specs; `shown` are the keys already editable in place.
 */
export function fieldStrip(basePath, fields, shown, { skip = [] } = {}) {
  const strip = h("div.ed-strip");
  for (const f of fields) {
    const [key, label, kind] = f;
    if (shown.has(key) || skip.includes(key)) continue;
    const path = [...basePath, key];
    if (kind === "list") {
      const box = chipList(path, { label, placeholder: label });
      box.prepend(svgIcon(ICONS[fieldIcon(key, kind)]));
      strip.appendChild(box);
    } else if (kind === "textarea") {
      // Not on the page yet: a typed line right here
      const p = h("p.ed-strip-text");
      editInPlace(p, { placeholder: label, multiline: true, read: () => getPath(ed.resume, path) ?? "", write: (v) => { setPath(ed.resume, path, v); changed(); } });
      p.textContent = String(getPath(ed.resume, path) ?? "");
      strip.appendChild(h("div.ed-strip-wide", h("span.ed-strip-label", label), p));
    } else {
      // a quiet property: its icon and its name until it's filled in; the format in the tooltip
      const field = stripInput(path, f);
      const input = field.querySelector("input");
      if (f[3]) input.title = `${label}, like ${f[3]}`;
      input.placeholder = label.replace(/ \(.*\)$/, "");
      input.size = Math.max(6, Math.min(36, (input.value || input.placeholder).length + 1));
      strip.appendChild(field);
    }
  }
  return strip.children.length ? strip : null;
}

// ---------------------------------------------------------------------------
// Item tools: move, duplicate, delete (icons only)
// ---------------------------------------------------------------------------

function iconBtn(icon, label, onclick, extra = "") {
  return h(`button.ed-tool${extra}`, { type: "button", "aria-label": label, title: label, onclick: (e) => {
    e.preventDefault();
    e.stopPropagation();
    onclick();
  } }, svgIcon(ICONS[icon]));
}

/** An icon-only edit button (the same everywhere). */
export function editIcon(label, onclick, extra = "") {
  return iconBtn("pencil", label, onclick, `.ed-edit-icon${extra}`);
}

// ---------------------------------------------------------------------------
// Images: a menu on the image itself
// ---------------------------------------------------------------------------

function pickFile() {
  return new Promise((resolve) => {
    const input = h("input", { type: "file", accept: ACCEPT, class: "visually-hidden" });
    input.addEventListener("change", () => {
      resolve(input.files?.[0] || null);
      input.remove();
    });
    document.body.appendChild(input);
    input.click();
  });
}

/** A box beside `anchor` to paste an image's address in. */
function linkBox(anchor, title, placeholder, onSet) {
  const input = h("input.ed-strip-input", { type: "url", placeholder, "aria-label": "Image link", spellcheck: "false", size: 1 });
  const use = () => {
    const v = input.value.trim();
    if (!v) return false;
    const err = validateField("url", v);
    input.setAttribute("aria-invalid", err ? "true" : "false");
    if (err) return toast(err, "error"), false;
    onSet(v);
    return true;
  };
  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (use()) box.close();
  });
  const box = editPopover(anchor, {
    title,
    fields: h("label.ed-strip-field.ed-pop-field", h("span.ed-strip-label", "Image address"), input),
    actions: [{ label: "Use this image", icon: "check", onclick: use }],
  });
}

/** Uploads (or, without an account, keeps as a data URL) an image; shows progress on `busyEl`. */
async function storeImage(kind, file, busyEl) {
  busyEl?.classList.add("is-busy");
  try {
    if (!ed.user) {
      const { imageToDataUrl } = await import("../images.js");
      return await imageToDataUrl(file, kind === "photo" ? { maxWidth: 480, maxHeight: 480, square: true } : { maxWidth: 1600, maxHeight: 1000 });
    }
    return await uploadImage(kind, file);
  } catch (e) {
    toast(e.message, "error");
    return "";
  } finally {
    busyEl?.classList.remove("is-busy");
  }
}

/**
 * What can be done with an image (banner, cover, project image), as menu
 * entries: upload, paste a link, remove. An image can also be dropped on
 * `dropOn`. Returns (button) => items, for imageMenu or a ribbon menu.
 */
export function imageItems(target, {
  kind, current, onSet, removeLabel = "Remove image", extra = [], linkTitle = "Image from a link",
  uploadLabel = "Upload an image…", linkLabel = "Paste an image link…", dropOn = target,
}) {
  const set = async (file) => {
    const url = await storeImage(kind, file, target);
    if (url) onSet(url);
  };
  if (dropOn) dropTarget(dropOn, set);
  return (button) => [
    { label: uploadLabel, icon: "upload", onclick: async () => {
      const f = await pickFile();
      if (f) set(f);
    } },
    { label: linkLabel, icon: "link", onclick: () => linkBox(button, linkTitle, "https://…/image.jpg", onSet) },
    current ? { label: removeLabel, icon: "trash", onclick: () => onSet("") } : null,
    ...extra,
  ].filter(Boolean);
}

/**
 * The menu on the image itself: a camera button, or, where there's no image yet,
 * a "+ Add…" button in its place (text).
 */
export function imageMenu(items, { label, text = "", cls = "" }) {
  const button = text
    ? h("button.btn.btn-ghost.ed-image-add-btn", { type: "button" }, svgIcon(ICONS.plus), h("span", text))
    : h("button.ed-tool.ed-image-btn", { type: "button", title: label }, svgIcon(ICONS.camera));
  return dropdown({ button, label, className: `.ed-image-menu${cls}`, items: items(button) });
}

function dropTarget(el, onFile) {
  el.addEventListener("dragover", (e) => {
    if (![...(e.dataTransfer?.items || [])].some((i) => i.kind === "file")) return;
    e.preventDefault();
    el.classList.add("is-drop");
  });
  el.addEventListener("dragleave", () => el.classList.remove("is-drop"));
  el.addEventListener("drop", (e) => {
    const f = [...(e.dataTransfer?.files || [])].find((x) => x.type.startsWith("image/"));
    el.classList.remove("is-drop");
    if (!f) return;
    e.preventDefault();
    onFile(f);
  });
}

// ---------------------------------------------------------------------------
// Profile photo: click, drop or paste an image, then position and zoom it
// right in the circle before saving
// ---------------------------------------------------------------------------

/**
 * @param {HTMLElement} photo   the .profile-photo element on the page
 * @param {object} o
 * @param {string} o.mode       "auto" | "gh" | "custom" | "none"
 * @param {(value: string) => void} o.onSet   "" automatic, "gh", "none" or an image URL
 * @param {object[]} [o.extra]  more menu entries
 */
export function photoEditor(photo, { mode, onSet, extra = [] }) {
  if (!photo || photo.closest(".ed-photo")) return;
  const wrap = h("div.ed-photo", { tabindex: "0", role: "group", "aria-label": "Profile photo. Drop or paste an image here, or open the menu to change it." });
  photo.replaceWith(wrap);
  wrap.appendChild(photo);
  const gh = githubForPreview();

  const choose = async () => {
    const f = await pickFile();
    if (f) crop(f);
  };
  const button = h("button.ed-photo-btn", { type: "button", title: "Change photo" }, svgIcon(ICONS.camera));
  const items = [
    { label: "Upload a photo…", icon: "upload", onclick: choose },
    gh && mode !== "gh" ? { label: `Use GitHub photo (@${gh.login})`, icon: "github", onclick: () => onSet("gh") } : null,
    { label: "Paste an image link…", icon: "link", onclick: () => linkBox(button, "Photo from a link", "https://…/photo.jpg", onSet) },
    mode !== "auto" ? { label: "Automatic (resume or GitHub photo)", icon: "user", onclick: () => onSet("") } : null,
    mode !== "none" ? { label: "Remove photo (show initials)", icon: "trash", onclick: () => onSet("none") } : null,
    ...extra,
  ].filter(Boolean);
  wrap.appendChild(dropdown({ button, label: "Change photo", className: ".ed-photo-menu", items }));
  // the whole photo opens the menu too
  photo.addEventListener("click", () => button.click());
  dropTarget(wrap, crop);
  wrap.addEventListener("paste", (e) => {
    const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith("image/"));
    if (f) {
      e.preventDefault();
      crop(f);
    }
  });

  /** Position + zoom inside the circle, then save a square crop. */
  async function crop(file) {
    if (!file.type.startsWith("image/")) return toast("That file isn't an image.", "error");
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      return toast("This image couldn't be read. Try a JPG, PNG or WebP.", "error");
    }
    const size = wrap.getBoundingClientRect().width || 160;
    const base = size / Math.min(bitmap.width, bitmap.height); // "cover" scale
    const state = { zoom: 1, x: 0, y: 0 };
    const canvas = h("canvas.ed-crop-canvas", { width: size * 2, height: size * 2, "aria-hidden": "true" });
    const ctx = canvas.getContext("2d");
    const clamp = () => {
      const s = base * state.zoom;
      const maxX = Math.max(0, (bitmap.width * s - size) / 2);
      const maxY = Math.max(0, (bitmap.height * s - size) / 2);
      state.x = Math.max(-maxX, Math.min(maxX, state.x));
      state.y = Math.max(-maxY, Math.min(maxY, state.y));
    };
    const draw = (target = ctx, out = size * 2) => {
      clamp();
      const s = base * state.zoom * (out / size);
      const w = bitmap.width * s;
      const hgt = bitmap.height * s;
      target.clearRect(0, 0, out, out);
      target.drawImage(bitmap, out / 2 - w / 2 + state.x * (out / size), out / 2 - hgt / 2 + state.y * (out / size), w, hgt);
    };
    const zoom = h("input.ed-crop-zoom", { type: "range", min: "1", max: "4", step: "0.01", value: "1", "aria-label": "Zoom" });
    zoom.addEventListener("input", () => {
      state.zoom = Number(zoom.value);
      draw();
    });
    const cancel = () => finish();
    const apply = async () => {
      const out = h("canvas", { width: 480, height: 480 });
      draw(out.getContext("2d"), 480);
      const blob = await new Promise((r) => out.toBlob(r, "image/jpeg", 0.9));
      finish();
      const url = await storeImage("photo", new File([blob], "photo.jpg", { type: "image/jpeg" }), wrap);
      if (url) onSet(url);
    };
    const panel = h("div.ed-crop-controls",
      h("span.ed-crop-hint", "Drag to position"),
      h("label.ed-crop-zoom-label", svgIcon(ICONS.search), zoom),
      h("div.ed-crop-actions",
        h("button.btn.btn-ghost.ed-small", { type: "button", onclick: cancel }, "Cancel"),
        h("button.btn.btn-primary.ed-small", { type: "button", onclick: apply }, svgIcon(ICONS.check), "Save photo")));
    wrap.classList.add("is-cropping");
    wrap.prepend(canvas);
    wrap.appendChild(panel);
    draw();

    // Drag (mouse, touch, pen) and wheel / pinch to zoom
    let drag = null;
    const pointers = new Map();
    canvas.addEventListener("pointerdown", (e) => {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, e);
      drag = { x: e.clientX, y: e.clientY, sx: state.x, sy: state.y, dist: 0, zoom: state.zoom };
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!drag) return;
      pointers.set(e.pointerId, e);
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        drag.dist ||= dist;
        state.zoom = Math.max(1, Math.min(4, drag.zoom * (dist / drag.dist)));
        zoom.value = String(state.zoom);
      } else {
        state.x = drag.sx + (e.clientX - drag.x);
        state.y = drag.sy + (e.clientY - drag.y);
      }
      draw();
    });
    const up = (e) => {
      pointers.delete(e.pointerId);
      if (!pointers.size) drag = null;
    };
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      state.zoom = Math.max(1, Math.min(4, state.zoom * (e.deltaY < 0 ? 1.08 : 0.93)));
      zoom.value = String(state.zoom);
      draw();
    }, { passive: false });
    const keys = (e) => {
      if (e.key === "Escape") cancel();
      if (e.key === "Enter") apply();
    };
    wrap.addEventListener("keydown", keys);
    zoom.focus();

    function finish() {
      wrap.classList.remove("is-cropping");
      canvas.remove();
      panel.remove();
      wrap.removeEventListener("keydown", keys);
      bitmap.close?.();
    }
  }
}
