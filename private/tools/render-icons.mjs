// Draws the installed app's icons into public/assets/images/ with a local
// Chrome: the bolt from logo.svg on the banner's colors. Run it after
// changing the logo, the colors below or a shortcut's icon, then look at them.
//   icons/icon-*           rounded, for desktops
//   icons/icon-maskable-*  to the edges: Android and iOS cut their own shape out of it
//   shortcuts/*            the menu on a long press of the app's icon (manifest.json)
// usage: node private/tools/render-icons.mjs     (CHROME_PATH if it isn't found)

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { ICONS } from "../../public/scripts/icons.js";

const IMAGES = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "assets", "images");
const GRADIENT = ["#2f5d62", "#3b3a5a", "#6c5c91"]; // --accent, --prime, --variant in style.css
const INK = "#f7f5f2"; // --base

const chrome = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].find((p) => p && existsSync(p));
if (!chrome) {
  console.error("Chrome wasn't found: set CHROME_PATH to where it is.");
  process.exit(1);
}

/** The drawing of one icon: `mark` (in its own viewBox) in the middle of 512 × 512, see-through around it. */
function icon({ mark, viewBox, scale, radius = 0 }) {
  const size = 512 * scale;
  const at = (512 - size) / 2;
  const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">${body}</svg>`;
  return {
    mark: svg(`<svg x="${at}" y="${at}" width="${size}" height="${size}" viewBox="${viewBox}">${mark}</svg>`),
    shape: svg(`<rect width="512" height="512" rx="${radius}"/>`),
  };
}

const path = readFileSync(join(IMAGES, "logo.svg"), "utf8").match(/\sd="([^"]+)"/)[1];
// The bolt's own middle, not logo.svg's: it sits a little high there
const bolt = { mark: `<path fill="${INK}" fill-rule="evenodd" d="${path}"/>`, viewBox: "6.63 3.46 111.3 111.3", scale: 0.64 };
const glyph = (svg) => ({
  mark: `<g fill="none" stroke="${INK}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${svg.replace(/^<svg[^>]*>|<\/svg>$/g, "")}</g>`,
  viewBox: "0 0 24 24",
  scale: 0.46,
});

const FILES = [
  ["icons/icon-192", 192, icon({ ...bolt, radius: 112 })],
  ["icons/icon-512", 512, icon({ ...bolt, radius: 112 })],
  ["icons/icon-maskable-192", 192, icon(bolt)],
  ["icons/icon-maskable-512", 512, icon(bolt)],
  ["shortcuts/portfolio", 192, icon(glyph(ICONS.pencil))],
  ["shortcuts/resume", 192, icon(glyph(ICONS.file))],
  ["shortcuts/post", 192, icon(glyph(ICONS.plus))],
];

// The page draws each one at its exact size and leaves the PNGs as text for
// --dump-dom. The gradient is worked out pixel by pixel: Chrome's own is
// dithered, which makes the big files more than twice the size.
const page = `<!doctype html><body><script>
const stops = ${JSON.stringify(GRADIENT)}.map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
const load = async (svg) => {
  const img = new Image();
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await img.decode();
  return img;
};
(async () => {
  const out = [];
  for (const [name, size, { mark, shape }] of ${JSON.stringify(FILES).replace(/</g, "\\u003c")}) {
    const c = Object.assign(document.createElement("canvas"), { width: size, height: size });
    const g = c.getContext("2d");
    const pixels = g.createImageData(size, size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const t = ((x + y) / (2 * size - 2)) * (stops.length - 1);
      const i = Math.min(Math.floor(t), stops.length - 2);
      const rgb = stops[i].map((v, k) => Math.round(v + (stops[i + 1][k] - v) * (t - i)));
      pixels.data.set([...rgb, 255], (y * size + x) * 4);
    }
    g.putImageData(pixels, 0, 0);
    g.globalCompositeOperation = "destination-in";
    g.drawImage(await load(shape), 0, 0, size, size);
    g.globalCompositeOperation = "source-over";
    g.drawImage(await load(mark), 0, 0, size, size);
    out.push(name + "=" + c.toDataURL("image/png").split(",")[1]);
  }
  document.body.textContent = "[" + out.join("|") + "]";
})();
</script></body>`;

const tmp = mkdtempSync(join(tmpdir(), "mz-icons-"));
try {
  const file = join(tmp, "icons.html");
  writeFileSync(file, page);
  const dom = execFileSync(chrome, ["--headless=new", "--disable-gpu", "--no-first-run", `--user-data-dir=${join(tmp, "profile")}`, "--virtual-time-budget=5000", "--dump-dom", pathToFileURL(file).href],
    { encoding: "utf8", maxBuffer: 1 << 26, timeout: 45000, stdio: ["ignore", "pipe", "ignore"] });
  const drawn = dom.match(/<body>\[([^\]]+)\]/)?.[1].split("|") || [];
  if (drawn.length !== FILES.length) throw new Error("Chrome didn't draw the icons. Close other headless Chromes and try again.");
  for (const item of drawn) {
    const i = item.indexOf("=");
    const png = Buffer.from(item.slice(i + 1), "base64");
    writeFileSync(join(IMAGES, `${item.slice(0, i)}.png`), png);
    console.log(`${item.slice(0, i)}.png  ${Math.round(png.length / 1024)} KB`);
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
