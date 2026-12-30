// The keyboard shortcuts list (public/scripts/edit/shortcuts.js): no key does two things in one
// editor, none takes a key the browser keeps, and the labels read right on a Mac and elsewhere.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SHORTCUTS, GROUPS, CONTEXTS, keysOf, keyParts, keyText, tip, ariaKeys, matches, shortcutFor } from "../../public/scripts/edit/shortcuts.js";

const key = (k, o = {}) => ({ key: k, code: o.code || "", ctrlKey: !!o.ctrl, metaKey: !!o.meta, altKey: !!o.alt, shiftKey: !!o.shift });

test("shortcuts: ids are unique and every one has a known group and editor", () => {
  const ids = SHORTCUTS.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const s of SHORTCUTS) {
    assert.ok(GROUPS.includes(s.group), `${s.id}: group ${s.group}`);
    assert.ok(s.in.length && s.in.every((c) => c in CONTEXTS), `${s.id}: editors`);
  }
});

test("shortcuts: no key does two things in the same editor", () => {
  for (const mac of [false, true]) {
    for (const ctx of Object.keys(CONTEXTS)) {
      const seen = new Map();
      // Esc is listed twice on purpose: what it does in a window and in a field
      for (const s of SHORTCUTS.filter((x) => x.in.includes(ctx) && !x.typed)) {
        for (const combo of keysOf(s, mac)) {
          assert.ok(!seen.has(combo), `${ctx} (${mac ? "Mac" : "other"}): ${combo} is both ${seen.get(combo)} and ${s.id}`);
          seen.set(combo, s.id);
        }
      }
    }
  }
});

test("shortcuts: none takes a key the browser keeps for itself", () => {
  // Chrome, Edge and Firefox don't let pages have these (or users expect the browser's own)
  const reserved = ["Mod+T", "Mod+W", "Mod+N", "Mod+Shift+N", "Mod+Shift+T", "Mod+Shift+W", "Mod+Tab", "Mod+Shift+Tab", "Mod+L", "Mod+D", "Mod+H", "Mod+J", "Mod+Q", "Mod+R", "Mod+F", "Mod+G", "Mod+U", "Mod+O", "Mod+Shift+Delete", "Mod+PageUp", "Mod+PageDown", "F5", "F11", "F12",
    ...Array.from({ length: 9 }, (_, i) => `Mod+${i + 1}`)];
  for (const mac of [false, true]) {
    for (const s of SHORTCUTS) for (const combo of keysOf(s, mac)) assert.ok(!reserved.includes(combo), `${s.id}: ${combo} belongs to the browser`);
  }
});

test("shortcuts: labels are Ctrl / Alt / Shift elsewhere and ⌘ / ⌥ / ⇧ on a Mac", () => {
  assert.deepEqual(keyParts("Mod+Shift+Z", false), ["Ctrl", "Shift", "Z"]);
  assert.deepEqual(keyParts("Mod+Shift+Z", true), ["⌘", "⇧", "Z"]);
  assert.deepEqual(keyParts("Mod+Alt+1", true), ["⌘", "⌥", "1"]);
  assert.deepEqual(keyParts("Mod+-", false), ["Ctrl", "−"]);
  assert.deepEqual(keyParts("Mod+=", false), ["Ctrl", "="]);
  assert.deepEqual(keyParts("## ", false), ["##", "Space"]);
  assert.equal(keyText("Mod+B", false), "Ctrl+B");
  assert.equal(keyText("Mod+B", true), "⌘B");
  assert.equal(tip("bold", "Bold", false), "Bold (Ctrl+B)");
  assert.equal(tip("redo", "Redo", false), "Redo (Ctrl+Shift+Z or Ctrl+Y)");
  assert.equal(tip("strike", "Strikethrough", false), "Strikethrough (Alt+Shift+5)");
  assert.equal(tip("strike", "Strikethrough", true), "Strikethrough (⌘⇧X)");
  assert.equal(ariaKeys("bold", false), "Control+B");
  assert.equal(ariaKeys("bold", true), "Meta+B");
  assert.equal(ariaKeys("zoomIn", false), "Control+Equal");
});

test("shortcuts: key presses match on either platform, digits by their key whatever Shift or Alt types", () => {
  assert.ok(matches(key("b", { ctrl: true }), "Mod+B", false));
  assert.ok(!matches(key("b", { ctrl: true }), "Mod+B", true), "Ctrl is not ⌘ on a Mac");
  assert.ok(matches(key("b", { meta: true }), "Mod+B", true));
  assert.ok(!matches(key("b", { ctrl: true, shift: true }), "Mod+B", false), "an extra Shift is another shortcut");
  assert.ok(matches(key("&", { ctrl: true, shift: true, code: "Digit7" }), "Mod+Shift+7", false));
  assert.ok(matches(key("%", { alt: true, shift: true, code: "Digit5" }), "Alt+Shift+5", false));
  assert.ok(matches(key("¡", { meta: true, alt: true, code: "Digit1" }), "Mod+Alt+1", true));
  assert.ok(matches(key("+", { ctrl: true, shift: true, code: "Equal" }), "Mod+=", false), "Ctrl++ zooms in too");
  assert.ok(matches(key("?", { shift: true, code: "Slash" }), "?", false));
  assert.ok(!matches(key("?", { ctrl: true, shift: true }), "?", false));
  assert.equal(shortcutFor(key("z", { ctrl: true, shift: true }), ["undo", "redo"], false), "redo");
  assert.equal(shortcutFor(key("z", { ctrl: true }), ["undo", "redo"], false), "undo");
  assert.equal(shortcutFor(key("Enter", { ctrl: true }), ["save", "publish"], false), "publish");
  assert.equal(shortcutFor(key("0", { ctrl: true, code: "Digit0" }), ["zoom100", "normal"], false), "zoom100");
  assert.equal(shortcutFor(key("0", { ctrl: true, alt: true, code: "Digit0" }), ["zoom100", "normal"], false), "normal");
});
