// ============================================================================
// SERVICE WORKER — the app opens at once, and without a connection
// - Our own files: from the saved copy. Each has a fingerprint below, so what's
//   saved is always one complete version, never a mix of old and new.
// - Pages: every address is the same app, so the saved index.html, at once.
// - A new deploy changes this file: the browser notices on the next visit, gets
//   only the files that changed, and the page reloads itself if it has just
//   been opened (scripts/app.js).
// - Raw GitHub content and avatars: saved copy first, refreshed behind it.
//   GitHub's API isn't kept here (the app uses ETags).
// ============================================================================

// Generated: node private/tools/check.mjs --fix
const VERSION = "aec5a28973c0";
// What a visitor needs, so a portfolio opens offline after one visit
const urlsToCache = {
  "/index.html": "says its version",
  "/manifest.json": "fbf10cf05544",
  "/assets/images/logo.svg": "d8eed050b1eb",
  "/markup/sandbox.html": "02f0fac9aded",
  "/styles/style.css?v=16": "406cfa605b9c",
  "/styles/global.css?v=9": "511376601f39",
  "/styles/header.css?v=12": "3aa4601e29fb",
  "/styles/navbar.css?v=6": "1c492a6eb122",
  "/styles/sections.css?v=9": "75679b4889e0",
  "/styles/projects.css?v=6": "2bc8e065160a",
  "/styles/detail.css?v=11": "6db80ae80933",
  "/styles/project-page.css?v=12": "e300e5c137ae",
  "/styles/blog.css?v=11": "73fe56c8c6ab",
  "/styles/home.css?v=8": "7c783af06382",
  "/styles/status.css?v=6": "395e062bd7c5",
  "/styles/animations.css?v=7": "55e605309a96",
  "/styles/editor.css?v=10": "257401308c0c",
  "/styles/account.css?v=13": "f16073c1f752",
  "/styles/ui.css?v=6": "5df7da3341df",
  "/styles/landing.css?v=6": "8bf3bf9b5f60",
  "/scripts/index.js?v=5": "09af28e56f72",
  "/scripts/app.js": "e5068c3cdccf",
  "/scripts/images.js": "b34571826c66",
  "/scripts/utils.js": "bf7c9eb9bfdc",
  "/scripts/template.js": "735c092e300a",
  "/scripts/account.js": "b4157cd8c138",
  "/scripts/styles.js": "faffcfe12247",
  "/scripts/icons.js": "7703024a86ba",
  "/scripts/router.js": "9e94e1697900",
  "/scripts/github.js": "924bbae34fb3",
  "/scripts/files.js": "b0ac41bfdebc",
  "/scripts/google.js": "52c12694f8cb",
  "/scripts/storage.js": "74697fc59c34",
  "/scripts/data.js": "b9870873be57",
  "/scripts/api.js": "da3ded7883b6",
  "/scripts/log.js": "d40fa6df89b1",
  "/scripts/posts.js": "6b6925ec488e",
  "/scripts/resume-file.js": "40774648c794",
  "/scripts/combine.js": "21ce3921cacc",
  "/scripts/account-link.js": "ef5f170a2f8a",
  "/scripts/contact.js": "04c75bd0b654",
  "/scripts/theme.js": "fdffa163fa80",
  "/scripts/config.js": "bbb3e94f2de1",
  "/scripts/subscriptions.js": "27ab33bb91b1",
  "/scripts/follow-sync.js": "fc5bfbd9ac6e",
  "/scripts/merge.js": "c5e4f93316a0",
  "/scripts/components.js": "29a18d9ba48e",
  "/scripts/markdown.js": "497df8aa9bed",
  "/scripts/latex.js": "6b05ede82e6c",
  "/scripts/embed.js": "f05043e0b024",
  "/scripts/highlight.js": "d8a6bc561f68",
  "/scripts/animations/code-reveal.js": "dc3660bc618a",
  "/scripts/languages.js": "50887e1c914a",
  "/scripts/animations/index.js": "b5e3ef66f22c",
  "/scripts/animations/dissolve.js": "0b7eaabe145b",
  "/scripts/views/landing.js": "5213e9bb7921",
  "/scripts/views/site-header.js": "0cbbfcc23b2a",
  "/scripts/site-text.js": "b2c70a278952",
  "/scripts/editing.js": "4230b27bff97",
  "/scripts/views/preview.js": "4353f6e31c0c",
  "/scripts/views/status.js": "357da05f817f",
};
// The rest of the app: the editor, the resume window, the docs. Kept for people
// who are signed in or installed the app (it asks, see app.js); for others, each
// file is kept when first used
const restOfApp = {
  "/styles/edit.css?v=79": "48422ed868cf",
  "/assets/images/themes/mz-portfolio-default.webp": "18034c0a900c",
  "/scripts/ask.js": "711738053d88",
  "/scripts/asks-store.js": "c9ecdb99f093",
  "/scripts/contact-access.js": "04688c6e806e",
  "/scripts/edit/core.js": "7a978f11635f",
  "/scripts/edit/datepicker.js": "eb7f01e053dd",
  "/scripts/edit/direct.js": "920847128950",
  "/scripts/edit/inline.js": "4b8f8f5e9382",
  "/scripts/edit/markdown-editor.js": "e5629d89737a",
  "/scripts/edit/mode.js": "ab591acca709",
  "/scripts/edit/page-tools.js": "0ac865609e32",
  "/scripts/edit/paginate.js": "291c7e64ae21",
  "/scripts/edit/popover.js": "e934e68fa337",
  "/scripts/edit/post-drafts.js": "23699627cfce",
  "/scripts/edit/post-page.js": "183b19683d40",
  "/scripts/edit/post-print.js": "d6cdc23c434e",
  "/scripts/edit/print-layout.js": "dc61f6a4c71b",
  "/scripts/edit/print-pages.js": "3930aacb6dbd",
  "/scripts/edit/readme.js": "d11406663fa0",
  "/scripts/edit/resume-editor.js": "d40a48b35ce0",
  "/scripts/edit/ribbon.js": "e13d4bc6479a",
  "/scripts/edit/settings-ui.js": "c47d3585f5ea",
  "/scripts/edit/shortcuts.js": "ff564c4b7e44",
  "/scripts/edit/site-window.js": "716624ccefe5",
  "/scripts/edit/text-editor.js": "279452cd113b",
  "/scripts/edit/window.js": "069641859641",
  "/scripts/editor-core.js": "e14f870cb564",
  "/scripts/email-dialog.js": "221fbcfc7e44",
  "/scripts/palette.js": "a26eefdb9eca",
  "/scripts/passes.js": "1934703c40ac",
  "/scripts/resume/helpers.js": "547e23c35014",
  "/scripts/resume/index.js": "3aae7af38205",
  "/scripts/resume/official-themes.js": "0cb07a8af771",
  "/scripts/resume/themes/elegant.js": "51e8a9d8529e",
  "/scripts/resume/themes/even.js": "d52f8e1f9788",
  "/scripts/resume/themes/flat.js": "cbfbf28554fa",
  "/scripts/resume/themes/kendall.js": "578c673edb0e",
  "/scripts/resume/themes/macchiato.js": "c3fe0d3f3201",
  "/scripts/resume/themes/onepage.js": "6a25b6ef73d8",
  "/scripts/resume/themes/portfolio.js": "184ba4105af2",
  "/scripts/resume/themes/professional.js": "78fca02bbe46",
  "/scripts/resume/themes/stackoverflow.js": "95f3847da9d9",
  "/scripts/ui.js": "700f4bcc462a",
  "/scripts/views/account-settings.js": "d9682bfd36ad",
  "/scripts/views/contact-access.js": "6c209e88499b",
  "/scripts/views/docs.js": "fe36d769de78",
};
// End of the generated part

const CACHE_NAME = `mz-portfolio-${VERSION}`;
const SHELL = "/index.html";
const OTHER_PAGES = ["/privacy"]; // addresses without .html that aren't the app
const RUNTIME_HOSTS = ["raw.githubusercontent.com", "gist.githubusercontent.com", "avatars.githubusercontent.com"];

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Whether an answer is the file of this version. The page itself says its version: the server fills in settings, so its bytes differ. */
async function isOurs(url, res) {
  if (url === SHELL) return (await res.text()).includes(`content="${VERSION}"`);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", await res.arrayBuffer()));
  return [...hash.slice(0, 6)].map((b) => b.toString(16).padStart(2, "0")).join("") === (urlsToCache[url] || restOfApp[url]);
}

/** Saves an answer, over an earlier one if there is one. Chrome 159 refuses that, though the standard allows it: then the earlier one goes first. */
async function save(cache, key, res) {
  const again = res.clone();
  try {
    await cache.put(key, res);
  } catch (e) {
    if (e.name !== "InvalidAccessError") throw e;
    await cache.delete(key);
    await cache.put(key, again);
  }
}

/**
 * Saves one of our files, if it's the right version. The host redirects
 * /index.html to / (and other pages the same way), and a browser refuses to
 * show a saved redirect as a page: hence the copy.
 */
async function put(cache, url, res) {
  if (!res.ok || !(await isOurs(url, res.clone()))) return false;
  await save(cache, url, res.redirected ? new Response(await res.blob(), { headers: res.headers }) : res);
  return true;
}

/** Gets one of our files: from the version before, if it didn't change, or from the network. */
async function keep(cache, url) {
  // Already here, from an install that was interrupted
  if (url !== SHELL && (await cache.match(url))) return;
  const before = url === SHELL ? null : await caches.match(url);
  if (before && (await put(cache, url, before))) return;
  // Right after a deploy the host may still answer with an old file for a moment
  for (const pause of [0, 1500, 4000, 8000]) {
    await wait(pause);
    if (await put(cache, url, await fetch(url, { cache: "no-cache" }))) return;
  }
  throw new Error(`${url} isn't the version this worker expects`); // the browser tries again on the next visit
}

let keepingRest = null;
/** Saves what's missing of the rest of the app. One that fails is tried again on the next visit. */
function keepRest() {
  keepingRest ||= caches.open(CACHE_NAME)
    .then((cache) => Promise.allSettled(Object.keys(restOfApp).map(async (url) => (await cache.match(url)) || keep(cache, url))))
    .finally(() => (keepingRest = null));
  return keepingRest;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.all(Object.keys(urlsToCache).map((url) => keep(cache, url)));
      // Someone who has the editor keeps it through an update, without asking again
      const had = await caches.match("/scripts/edit/mode.js");
      if (had) await keepRest();
      await self.skipWaiting();
    }),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

/** A file of this version: the saved copy, or the network once. */
async function ourFile(event, url) {
  const cache = await caches.open(CACHE_NAME);
  const saved = await cache.match(url);
  if (saved) return saved;
  const res = await fetch(event.request);
  event.waitUntil(put(cache, url, res.clone()).catch(() => {}));
  return res;
}

/** Files that aren't listed (icons, a version this worker doesn't know): the network, or the last copy offline. */
async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const res = await fetch(request);
    if (res.ok) save(cache, request, res.clone()).catch(() => {});
    return res;
  } catch {
    return (await cache.match(request)) || (await cache.match(request, { ignoreSearch: true })) || Response.error();
  }
}

/** Any address of the app: the saved page, refreshed behind it in case the server's settings changed. */
async function appPage(event) {
  const cache = await caches.open(CACHE_NAME);
  const saved = await cache.match(SHELL);
  if (!saved) return fetch(event.request);
  event.waitUntil(fetch(SHELL).then((res) => put(cache, SHELL, res)).catch(() => {}));
  return saved;
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((res) => {
      if (res.ok) save(cache, request, res.clone()).catch(() => {});
      return res;
    })
    .catch(() => cached || Response.error());
  return cached || network;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    // "no-store" must be the current one: a file the editor changes, or a pass that may have ended (data.js)
    if (RUNTIME_HOSTS.includes(url.hostname) && request.cache !== "no-store") event.respondWith(staleWhileRevalidate(request));
    return;
  }
  if (url.pathname.startsWith("/api/")) return; // sign-in redirects

  // Files with an extension (feed.xml, privacy.html, the sandbox an HTML tab runs in) are not the app
  const isApp = request.mode === "navigate" && request.destination === "document"
    && !/\.(html|xml|txt|json)$/i.test(url.pathname) && !url.pathname.startsWith("/markup/") && !OTHER_PAGES.includes(url.pathname);
  const file = url.pathname + url.search;
  if (isApp) event.respondWith(appPage(event));
  else if (urlsToCache[file] || restOfApp[file]) event.respondWith(ourFile(event, file));
  else event.respondWith(networkFirst(request));
});

// ============================================================================
// BLOG SUBSCRIPTIONS (see scripts/subscriptions.js). The followed blogs live in
// this browser's IndexedDB only; this checks their RSS feeds in the background
// (periodicsync) or when the site asks (message), and notifies of new posts.
// ============================================================================

const SUBS_DB = "mz-subscriptions";

function subsStore(mode, fn) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SUBS_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("blogs", { keyPath: "feed" });
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const t = req.result.transaction("blogs", mode);
      const r = fn(t.objectStore("blogs"));
      t.oncomplete = () => resolve(r && r.result);
      t.onerror = () => reject(t.error);
    };
  });
}

// Keep in step with feedItems in scripts/subscriptions.js (tests run both on the same feed)
function feedItems(xml) {
  const unescape = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
  const tag = (block, name) => {
    const m = block.match(new RegExp("<" + name + "[^>]*>([\\s\\S]*?)</" + name + ">"));
    return m ? unescape(m[1].trim()) : "";
  };
  return [...String(xml).matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, block]) => {
    const link = tag(block, "link");
    return { title: tag(block, "title"), link, guid: tag(block, "guid") || link };
  });
}

async function checkSubscriptions() {
  if (self.Notification && Notification.permission !== "granted") return;
  const blogs = (await subsStore("readonly", (s) => s.getAll())) || [];
  for (const blog of blogs) {
    try {
      const res = await fetch(blog.feed, { cache: "no-store" });
      if (!res.ok) continue;
      const items = feedItems(await res.text());
      const fresh = items.filter((i) => !blog.seen.includes(i.guid));
      if (!fresh.length) continue;
      const one = fresh.length === 1;
      await self.registration.showNotification(one ? `New post · ${blog.name}` : `${fresh.length} new posts · ${blog.name}`, {
        body: one ? fresh[0].title : fresh.slice(0, 3).map((i) => i.title).join("\n"),
        icon: "/assets/images/icons/icon-192.png",
        tag: blog.feed,
        data: { url: one ? fresh[0].link : blog.blogUrl },
      });
      blog.seen = [...new Set([...items.map((i) => i.guid), ...blog.seen])].slice(0, 500);
      await subsStore("readwrite", (s) => s.put(blog));
    } catch {
      // offline or the feed moved: try again next time
    }
  }
}

self.addEventListener("periodicsync", (event) => {
  if (event.tag === "mz-blog-check") event.waitUntil(checkSubscriptions());
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "mz-check-subscriptions") event.waitUntil(checkSubscriptions());
  if (event.data && event.data.type === "mz-keep-app") event.waitUntil(keepRest());
});

// ============================================================================
// CONTACT REQUESTS (scripts/passes.js, asks-store.js). A visitor's browser
// encrypted it for this one; it's kept in this browser's IndexedDB only.
// ============================================================================

const clip = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");

/** A request as we keep it: anyone could have sent it, so only what we know, and short. */
function readAsk(event) {
  try {
    const d = event.data.json();
    if (d.t !== "ask" || !/^[0-9a-f]{24}$/.test(d.id) || !/^[\w-]{43}$/.test(d.key)) return null;
    const want = ["email", "phone", "address"].filter((k) => Array.isArray(d.want) && d.want.includes(k));
    return want.length ? { id: d.id, key: d.key, name: clip(d.name, 80) || "Someone", email: clip(d.email, 120), company: clip(d.company, 80), note: clip(d.note, 600), to: clip(d.to, 100), want, at: new Date().toISOString() } : null;
  } catch {
    return null;
  }
}

function asksStore(mode, fn) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("mz-asks", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("asks", { keyPath: "id" });
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const t = req.result.transaction("asks", mode);
      const r = fn(t.objectStore("asks"));
      t.oncomplete = () => { req.result.close(); resolve(r && r.result); };
      t.onerror = () => { req.result.close(); reject(t.error); };
    };
  });
}

self.addEventListener("push", (event) => {
  event.waitUntil((async () => {
    const ask = readAsk(event);
    if (!ask) return;
    const had = await asksStore("readonly", (s) => s.count());
    if (had < 200) await asksStore("readwrite", (s) => s.put(ask));
    const what = ask.want.map((k) => ({ email: "email address", phone: "phone number", address: "street address" })[k]).join(" and ");
    await self.registration.showNotification(`${ask.name}${ask.company ? ` (${ask.company})` : ""} asks for your ${what}`, {
      body: ask.note || "Open to approve or decline.",
      icon: "/assets/images/icons/icon-192.png",
      tag: `ask-${ask.id}`,
      data: { url: "/?requests" },
    });
    if (self.navigator.setAppBadge) await self.navigator.setAppBadge(had + 1).catch(() => {});
    for (const c of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) c.postMessage({ type: "mz-ask" });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const win = wins.find((w) => new URL(w.url).origin === self.location.origin);
    if (win) {
      await win.focus();
      return win.navigate(url).catch(() => self.clients.openWindow(url));
    }
    return self.clients.openWindow(url);
  })());
});
