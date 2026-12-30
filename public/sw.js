// ============================================================================
// SERVICE WORKER — app shell offline + cached raw content
// Navigations: network first, falling back to the cached shell (every path is
// the SPA). Same-origin assets and raw GitHub/gist content: stale-while-
// revalidate. GitHub API calls are not cached here (the app uses ETags).
// ============================================================================

const CACHE_NAME = "mz-portfolio-v131";
const SHELL = "/index.html";
// What a visitor needs, so a portfolio opens offline after one visit.
// Generated: node private/tools/check.mjs --fix
const urlsToCache = [
  "/index.html",
  "/manifest.json",
  "/assets/images/logo.svg",
  "/markup/sandbox.html",
  "/styles/style.css?v=16",
  "/styles/global.css?v=8",
  "/styles/header.css?v=12",
  "/styles/navbar.css?v=6",
  "/styles/sections.css?v=8",
  "/styles/projects.css?v=6",
  "/styles/detail.css?v=11",
  "/styles/project-page.css?v=12",
  "/styles/blog.css?v=11",
  "/styles/home.css?v=7",
  "/styles/status.css?v=6",
  "/styles/animations.css?v=7",
  "/styles/editor.css?v=8",
  "/styles/account.css?v=13",
  "/styles/ui.css?v=6",
  "/styles/landing.css?v=6",
  "/scripts/index.js?v=5",
  "/scripts/app.js",
  "/scripts/images.js",
  "/scripts/utils.js",
  "/scripts/template.js",
  "/scripts/account.js",
  "/scripts/styles.js",
  "/scripts/icons.js",
  "/scripts/router.js",
  "/scripts/github.js",
  "/scripts/google.js",
  "/scripts/storage.js",
  "/scripts/data.js",
  "/scripts/api.js",
  "/scripts/log.js",
  "/scripts/posts.js",
  "/scripts/resume-file.js",
  "/scripts/files.js",
  "/scripts/combine.js",
  "/scripts/account-link.js",
  "/scripts/theme.js",
  "/scripts/config.js",
  "/scripts/subscriptions.js",
  "/scripts/follow-sync.js",
  "/scripts/merge.js",
  "/scripts/components.js",
  "/scripts/markdown.js",
  "/scripts/latex.js",
  "/scripts/embed.js",
  "/scripts/highlight.js",
  "/scripts/animations/code-reveal.js",
  "/scripts/languages.js",
  "/scripts/animations/index.js",
  "/scripts/animations/dissolve.js",
  "/scripts/views/landing.js",
  "/scripts/views/site-header.js",
  "/scripts/editing.js",
  "/scripts/views/preview.js",
  "/scripts/views/status.js",
];
// The rest of the app: the editor, the resume window, the docs. Kept for people
// who are signed in or installed the app (it asks, see app.js), so shortcuts work
// offline and after an update; for others, each file is cached when first used.
// Generated, like the list above
const restOfApp = [
  "/styles/edit.css?v=78",
  "/assets/images/themes/mz-portfolio-default.webp",
  "/scripts/edit/core.js",
  "/scripts/edit/datepicker.js",
  "/scripts/edit/direct.js",
  "/scripts/edit/inline.js",
  "/scripts/edit/markdown-editor.js",
  "/scripts/edit/mode.js",
  "/scripts/edit/page-tools.js",
  "/scripts/edit/paginate.js",
  "/scripts/edit/popover.js",
  "/scripts/edit/post-drafts.js",
  "/scripts/edit/post-page.js",
  "/scripts/edit/post-print.js",
  "/scripts/edit/print-layout.js",
  "/scripts/edit/print-pages.js",
  "/scripts/edit/readme.js",
  "/scripts/edit/resume-editor.js",
  "/scripts/edit/ribbon.js",
  "/scripts/edit/settings-ui.js",
  "/scripts/edit/shortcuts.js",
  "/scripts/edit/site-window.js",
  "/scripts/edit/text-editor.js",
  "/scripts/edit/window.js",
  "/scripts/editor-core.js",
  "/scripts/palette.js",
  "/scripts/resume/helpers.js",
  "/scripts/resume/index.js",
  "/scripts/resume/official-themes.js",
  "/scripts/resume/themes/elegant.js",
  "/scripts/resume/themes/even.js",
  "/scripts/resume/themes/flat.js",
  "/scripts/resume/themes/kendall.js",
  "/scripts/resume/themes/macchiato.js",
  "/scripts/resume/themes/onepage.js",
  "/scripts/resume/themes/portfolio.js",
  "/scripts/resume/themes/professional.js",
  "/scripts/resume/themes/stackoverflow.js",
  "/scripts/ui.js",
  "/scripts/views/account-settings.js",
  "/scripts/views/docs.js",
];
const RUNTIME_HOSTS = ["raw.githubusercontent.com", "gist.githubusercontent.com", "avatars.githubusercontent.com"];

/**
 * Saves one of our files. The host redirects /index.html to / (and other pages
 * the same way), and a browser refuses to show a saved redirect as a page:
 * without the copy below, nothing opens offline after a first visit.
 */
async function keep(cache, url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  await cache.put(url, res.redirected ? new Response(await res.blob(), { headers: res.headers }) : res);
}

let keepingRest = null;
/** Saves what's missing of the rest of the app. One that fails is tried again on the next visit. */
function keepRest() {
  keepingRest ||= caches.open(CACHE_NAME)
    .then((cache) => Promise.allSettled(restOfApp.map(async (url) => (await cache.match(url)) || keep(cache, url))))
    .finally(() => (keepingRest = null));
  return keepingRest;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => Promise.all(urlsToCache.map((url) => keep(cache, url)))).then(() => self.skipWaiting()),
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

/** Our own files: always try the network first, so a new deploy shows at once; cache = offline fallback. */
async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const res = await fetch(request);
    if (res.ok) cache.put(request, res.clone());
    return res;
  } catch {
    return (await cache.match(request)) || (await cache.match(request, { ignoreSearch: true })) || Response.error();
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((res) => {
      if (res.ok) cache.put(request, res.clone());
      return res;
    })
    .catch(() => cached || Response.error());
  return cached || network;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin === self.location.origin && url.pathname.startsWith("/api/")) return; // sign-in redirects

  // Pages: the host serves index.html for every route (SPA fallback); offline,
  // serve the cached shell for any route. Files with an extension (feed.xml,
  // privacy.html, the sandbox an HTML tab runs in) are not the app.
  const isApp = request.destination === "document" && !/\.(html|xml|txt|json)$/i.test(url.pathname);
  if (request.mode === "navigate" && isApp && url.origin === self.location.origin) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            event.waitUntil(caches.open(CACHE_NAME).then((c) => c.put(SHELL, copy)));
          }
          return res;
        })
        .catch(async () => (await caches.match(SHELL)) || Response.error()),
    );
    return;
  }

  if (url.origin === self.location.origin) event.respondWith(networkFirst(request));
  else if (RUNTIME_HOSTS.includes(url.hostname)) event.respondWith(staleWhileRevalidate(request));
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
