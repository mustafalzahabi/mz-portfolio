// ============================================================================
// DOCS — a guide (written here) plus the settings reference (generated from
// CONFIG_SCHEMA). Sidebar on desktop, a "Contents" menu on phones, and the
// current section is highlighted while you scroll.
// ============================================================================

import { h, svgIcon, copyText, toast } from "../utils.js";
import { ICONS } from "../icons.js";
import { CONFIG_SCHEMA, AI_ENABLED } from "../config.js";
import { BASE_PATH } from "../router.js";
import { siteHeader } from "./site-header.js";
import { PAGES } from "../site-text.js";
import { SHORTCUTS, GROUPS, CONTEXTS, keysOf, keyParts, isMac } from "../edit/shortcuts.js";

// ---------------------------------------------------------------------------
// Small content helpers
// ---------------------------------------------------------------------------

const p = (...c) => h("p", ...c);
const code = (t) => h("code", t);
const ul = (...items) => h("ul", items.map((i) => h("li", i)));
const ol = (...items) => h("ol", items.map((i) => h("li", i)));
const link = (href, text) => h("a", { href }, text);
const note = (...c) => h("aside.docs-note", svgIcon(ICONS.alert), h("div", ...c));

function codeBlock(text, label = "") {
  return h("div.docs-code",
    h("div.docs-code-bar",
      h("span", label),
      h("button.docs-copy", { type: "button", onclick: async () => toast((await copyText(text)) ? "Copied" : "Couldn't copy") }, svgIcon(ICONS.copy), "Copy"),
    ),
    h("pre", h("code", text)),
  );
}

function table(head, rows) {
  return h("div.table-wrap",
    h("table.docs-table",
      h("thead", h("tr", head.map((t) => h("th", { scope: "col" }, t)))),
      h("tbody", rows.map((r) => h("tr", r.map((c, i) => (i ? h("td", c) : h("th", { scope: "row" }, c)))))),
    ),
  );
}

// ---------------------------------------------------------------------------
// Guide
// ---------------------------------------------------------------------------

/** Every shortcut, from the same list the editors use (edit/shortcuts.js). */
function shortcutsPage() {
  const mac = isMac();
  const keys = (s) => keysOf(s, mac).flatMap((combo, i) => [i ? " or " : null, ...keyParts(combo, mac).map((k) => h("kbd", k))]).filter(Boolean);
  const where = (s) => (s.in.length === Object.keys(CONTEXTS).length ? "Everywhere" : s.in.map((c) => CONTEXTS[c]).join(", "));
  return [
    p("The keys follow Google Docs and Word, so most will feel familiar. Keys the browser keeps for itself (Ctrl+1 to 9, Ctrl+T, Ctrl+W, Ctrl+N…) are left alone. ",
      mac ? "On a Mac: ⌘ Command, ⌥ Option, ⇧ Shift." : "On a Mac, Ctrl is ⌘ and Alt is ⌥."),
    p("In any editor, Ctrl+/ (⌘/ on a Mac) opens this list, searchable. So does ? when you're not typing; that single key can be turned off in the list. Esc closes a menu, a box or a preview, never the editor itself."),
    ...GROUPS.flatMap((g) => [
      h("h3", g),
      table(["Action", "Keys", "Where"], SHORTCUTS.filter((s) => s.group === g).map((s) => [s.note ? [s.label, h("br"), h("small", s.note)] : s.label, h("span.docs-keys", keys(s)), where(s)])),
    ]),
  ];
}

const TABS_EXAMPLE = `"meta": {
  "mz-portfolio-config": {
    "tabs": [
      { "label": "Talks", "type": "markdown", "content": "## Talks\\n\\n- Fast sites without a build" },
      { "label": "Notes", "type": "markdown", "url": "https://raw.githubusercontent.com/you/notes/main/README.md" },
      { "label": "Demo", "type": "html", "url": "https://gist.githubusercontent.com/you/<gist-id>/raw/demo.html", "height": 480 },
      { "label": "Store", "type": "link", "url": "https://example.com" }
    ]
  }
}`;

const host = () => `${location.host}${BASE_PATH}`;

const GUIDE = [
  {
    group: "Getting started",
    pages: [
      { id: "overview", title: "Overview", body: () => [
        p("mz-portfolio turns what you've done into a fast, mobile-first portfolio: a profile, projects, experience, a blog and a printable resume. You edit it right on the page."),
        p("There's no account to create here, and this site keeps no copy. Your portfolio is saved to your own account: as a gist on GitHub, or in a folder in your Google Drive. Anyone can open it at a short link."),
        ul(
          [h("strong", "Editing on the page."), " Click any text and type; everything else is edited right where it shows."],
          [h("strong", "GitHub, merged."), " Your repos, languages and photo fill in on their own."],
          [h("strong", "Yours to keep."), " The data is plain JSON you can export at any time, compatible with JSON Resume tools."],
        ),
      ] },
      { id: "create", title: "Create your portfolio", body: () => [
        ol(
          ["Click ", link(`${BASE_PATH}edit`, "Create your portfolio"), " or ", h("strong", "Sign in"), " with GitHub or Google. GitHub asks only for permission to create gists; Google only for the files this app creates in your Drive."],
          ["Your portfolio opens in edit mode. Even with just a name it looks finished; fill in what you have."],
          [h("strong", "Publish"), ". Your portfolio is live at ", code(`${host()}your-username`), " (GitHub) or at an address made from your Drive folder's ID (Google)."],
        ),
        p("Not ready to sign in? ", link(`${BASE_PATH}preview`, "Try it"), " lets you build one in this browser first, then sign in to publish it."),
      ] },
      { id: "sign-in", title: "Signing in", body: () => [
        table(["Sign in with", "It lets this site", "It lasts"], [
          ["GitHub", "Create and change your gists. Changing a public repository is asked for separately, only when you save a README", "Until you sign out"],
          ["Google", "Use the files it creates in your Drive, and its own hidden folder there. It can't see your other files", "About an hour, then it's renewed when you publish"],
        ]),
        p("The sign-in is kept in this browser and sent only to GitHub or Google. On a shared computer, sign out from your avatar when you're done."),
        p("Rather not use the GitHub button? When you're asked to sign in to save, choose ", h("strong", "Use a personal access token instead"), " and paste a token with the ", code("gist"), " permission. More in the ", link(`${BASE_PATH}privacy.html`, "privacy policy"), "."),
      ] },
      { id: "addresses", title: "Addresses", body: () => [
        table(["Address", "Opens"], [
          [code("/username"), "A GitHub user's portfolio"],
          [code("/<drive-id>"), "A portfolio stored in Google Drive"],
          [code("/<id>/project/<slug>"), "One project's page"],
          [code("/<id>/blog"), "The blog, and each post under it"],
          [code("/<id>/blog?tag=<tag>"), "The posts with that tag"],
          [code("/<id>/blog/<series>"), "All parts of a series, in order"],
          [code("/username/feed.xml"), "The blog's RSS feed (GitHub portfolios)"],
          [code("/<id>/tab/<slug>"), "A custom tab"],
          [code("/<id>/resume"), "The resume viewer"],
          [code("/<id>#projects"), "Scrolls to a section"],
          [code("/edit"), "Your own portfolio in the editor. ", code("/resume/edit"), " opens your resume, ", code("/edit/post"), " a new blog post"],
        ]),
        p("GitHub usernames and Drive IDs look different, so one address form covers both. ", code("/gh/username"), " still works and redirects. Add ", code("?gistname=cv"), " to load ", code("cv.json"), " instead of the default file."),
        note(h("strong", "A “try again later” countdown?"), " GitHub allows 60 requests an hour from people who aren't signed in, and opening a portfolio for the first time takes about three. When they run out, the copy saved in the browser is shown, or a countdown if there is none. The portfolio then loads by itself."),
      ] },
    ],
  },
  {
    group: "Editing",
    pages: [
      { id: "edit-mode", title: "Edit mode", body: () => [
        p("Open your own portfolio while signed in and click ", h("strong", "Edit"), " in its top left corner (beside the theme switch on a project or a post). Edit mode is a page of its own: links inside your portfolio stay in it, and Back or ", h("strong", "Done"), " leaves it. Other people's portfolios never show edit controls."),
        ul(
          [h("strong", "Type on the page."), " Your name, title, section headings, job titles, companies, summaries and highlights are edited right where they are. Enter starts the next highlight, Backspace in an empty one removes it, Escape undoes what you just typed."],
          [h("strong", "Everything else in place too."), " Dates, links, locations and lists sit in a small strip inside each item. The photo, banner, post cover and project images have their menu on them, or drop an image there."],
          [h("strong", "The ribbon."), " Click a section or an entry: a soft outline shows it, and Home moves, duplicates or deletes the entry, and moves or hides the section. The + buttons on the page add things right where they go; Insert lists everything you can add from anywhere. Design has the look of the site. A project or a tab gets a ribbon tab of its own while you're on it."],
          [h("strong", "Projects and posts"), " have their own pages, and that's where they're edited. On the profile and the blog list they only show an Edit button that takes you there."],
          [h("strong", "From GitHub."), " Text that comes from a repo (its description or README) is shown greyed out while editing. Project → From GitHub chooses what shows, and Project → Edit README edits it: saving it asks for permission to change your public repositories, once or always."],
          [h("strong", "Sections."), " Click a section, then move or hide it from Home. Insert → Section ▾ adds a section (or an entry to one). View → Hidden ▾ lists everything hidden from visitors (the Blog tab, sections, contact details, GitHub repos) and shows any of it again with a click."],
          [h("strong", "Tabs."), " The + at the end of the tabs (or Insert → Tab) adds a tab and opens it with its name ready to type. Its name can be typed in the tab or in the heading on its page; each follows the other as you type. The × on a tab you added deletes it (an empty tab at once, otherwise after asking; Ctrl+Z brings it back). The Blog tab has an eye instead, which hides it; View → Hidden shows it again. A tab is edited right where it shows, in one of four modes from the title bar: Write (formatted text, as visitors see it), Markdown, HTML (HTML, CSS and JavaScript run as a page) or Website (another site shown in the tab when it allows it, its official player for video, music, design and document sites, a card that opens it otherwise, or a tab that links straight to it). An empty tab offers starting points that fit its mode."],
          [h("strong", "Printing."), " The resume editor's Print tab and a post's Print tab show the page exactly as it prints, in sheets. Page setup picks the paper (Letter, A4, Legal, A5), orientation and margins (or your own, per side). Fit sets the size of everything, Shrink one page makes it just small enough for one page less, and Fit on 1 or 2 pages finds the largest size that does. Click any block on the page to start it on a new page, keep it with the next block, or hide it on paper; the bar between two sheets says what starts the next page, and Pull back puts it on the page before (by making everything a little smaller) or Remove break takes your page break out. Header & footer adds page numbers and your name (or the post's title) on each page. The margins and page numbers are part of the page itself, so the ones your browser's print window remembers don't replace them. The resume's layout is saved with your portfolio, so visitors' prints and PDFs use it too; a post's is kept on this device."],
          [h("strong", "Site settings"), " (Design → All settings, or any button in Design for one of them) opens over the page, grouped into Style, Layout, Content, Resume, Sharing and Advanced: colors, layout, animations, SEO, every setting in the ", link("#reference", "reference"), " below, and the raw JSON."],
          [h("strong", "Keys."), " Ctrl+Z and Ctrl+Shift+Z undo and redo, Ctrl+S saves the draft, Ctrl+Enter publishes, Ctrl+/ (or ?) lists every shortcut: see ", link("#shortcuts", "Keyboard shortcuts"), "."],
        ),
      ] },
      { id: "shortcuts", title: "Keyboard shortcuts", body: shortcutsPage },
      { id: "drafts", title: "Drafts and publishing", body: () => [
        p("Changes are a draft until you publish. The draft is kept in this browser automatically."),
        ul(
          [h("strong", "Save draft to your account"), " (File) stores it in a secret gist (", code("portfolio-private-draft.json"), ") on GitHub, or in the app's hidden Drive folder on Google, so you can continue on another device. It's deleted when you publish. A secret gist isn't listed anywhere, but anyone who has its link can open it."],
          [h("strong", "Publish"), " updates your portfolio's gist or Drive file, or creates it the first time. Only what you changed is written: fields this site doesn't use stay as they were. If it changed elsewhere since you opened it, you choose which version wins."],
        ),
      ] },
      { id: "app", title: "Install it as an app", body: () => [
        ul(
          [h("strong", "Android:"), " in Chrome's menu, choose ", h("strong", "Add to Home screen"), ", then ", h("strong", "Install"), "."],
          [h("strong", "iPhone and iPad:"), " in Safari, use ", h("strong", "Share → Add to Home Screen"), "."],
          [h("strong", "Computer:"), " in Chrome or Edge, use the install icon in the address bar."],
        ),
        p("On Android, hold the app's icon to go straight to ", h("strong", "Edit portfolio"), ", ", h("strong", "Edit resume"), " or ", h("strong", "New post"), ". On Windows, right-click it in the taskbar."),
      ] },
      { id: "projects", title: "Projects and GitHub", body: () => [
        p("Projects you add are matched with your GitHub repos by name or link, picking up their README, languages and images. Repos you didn't add can be shown too (see ", code("projects.github"), ")."),
        p("Each project has its own page, and that's where you edit it, including its images (the first is the cover; click one, and Project → Images moves, replaces or removes it). A repo that only comes from GitHub has ", h("strong", "Add to my resume"), " (then it's fully editable) and ", h("strong", "Hide this repo"), "."),
      ] },
      { id: "blog", title: "Blog", body: () => [
        p("Click ", h("strong", "New post"), " on the blog page while editing. Posts are written in Markdown, and each one is saved as its own gist (or Markdown file in your Drive folder), published separately from the rest of the portfolio."),
        p("Public gists with a ", code(".md"), " file show up as posts. For Drive portfolios, ", code(".md"), " files in the folder do. If you already blog from gists, nothing needs to change."),
        p("Each post is one Markdown file with optional frontmatter at the top. The keys are the ones dev.to uses (plus ", code("date"), " and ", code("slug"), "), so a post can be copied to dev.to, Hashnode, Jekyll or Hugo as is:"),
        codeBlock(`---
title: "Shipping a portfolio without a backend"
description: "What I learned building on gists."
date: 2026-11-20
tags: [javascript, webdev]
cover_image: "https://example.com/cover.png"
canonical_url: "https://example.com/original-post"
slug: no-backend-portfolio
published: true
---

Write the post in **Markdown** here.`, "post.md"),
        ul(
          ["Without a ", code("title"), ", the gist's description is used, then the first ", code("# heading"), ", then the file name."],
          ["Without a ", code("date"), ", a ", code("YYYY-MM-DD-"), " file name prefix is used, then the gist's creation date."],
          [code("published: false"), " (or ", code("draft: true"), ") hides a post. ", code("summary"), ", ", code("image"), " and comma-separated tags are read too."],
          [code("slug"), " keeps the post's address stable when you rename it. The editor writes it for you."],
          [code('series: "Databases"'), " groups posts under one name and one address, and ", code("part: 1"), " sets their order. The blog page lists every series with its number of parts."],
          ["Each tag has its own address, such as ", code("/<id>/blog?tag=essays"), ": click a tag on a post, or a filter on the blog page, and share the link."],
        ),
      ] },
      { id: "images", title: "Photos and images", body: () => [
        p("Your photo can be your GitHub avatar, an upload, a link, or none. The banner can be a gradient or an image. Uploads are resized in the browser and stored in your own account (a gist, or your Drive folder), so nothing depends on a third-party host."),
      ] },
    ],
  },
  {
    group: "Your data",
    pages: [
      { id: "storage", title: "Where it's stored", body: () => [
        p("Everything lives in one JSON file, ", code("resume.json"), ", in a gist on your GitHub account or in the mz-portfolio folder in your Google Drive. Content follows the open JSON Resume format, so other tools can read it; settings are kept beside it."),
        table(["Part", "Where in the file"], [
          ["Your content", [code("basics"), ", ", code("work"), ", ", code("projects"), " and the other sections"]],
          ["Portfolio settings", code("meta[\"mz-portfolio-config\"]")],
          ["Resume theme", code("meta.theme")],
          ["Uploaded images and the text of your tabs", ["files beside it, named ", code("portfolio-…"), ". Leave them there"]],
        ]),
        note(h("strong", "Hiding isn't deleting."), " Something you hide (a phone number, a section) no longer shows on this site, but it stays in resume.json, which is public and which other JSON Resume sites can read. Delete it to take it out, or choose ", h("strong", "On request"), " for a contact detail."),
        p(h("strong", "Contact details on request."), " While editing, tap your email, phone number or location to choose who can see it. ", h("strong", "Everyone"), " puts it in resume.json. ", h("strong", "On request"), " keeps it in a private file in your own account instead: visitors see “Phone on request” and how to ask for it. A new phone number starts on request. Your own prints and PDFs still have it; the Print tab in the resume editor can leave it out, or make the portfolio link in the PDF show it on the page too. GitHub also keeps the versions you published before: Account settings → Data → Replace the gist removes them. A number you typed inside other text, such as your summary, isn't found or hidden."),
        p(h("strong", "Giving someone your details."), " Account settings → Contact details lists everyone who can see them. There are three ways:"),
        ul(
          [h("strong", "Private links."), " Make a link for a person or company and send it to them. Whoever opens it sees the details you chose, on your portfolio and in your resume there."],
          [h("strong", "Requests."), " Visitors send you an email that's written for them, with a link that opens the request here to approve, on any device. Or switch on ", h("strong", "Notifications on this device"), " to get requests directly, even when the site is closed (on an iPhone or iPad, add this site to your Home Screen first). Then they only type their email address. When you approve, you get an email to send them, with their private link."],
          [h("strong", "Your PDF."), " When the resume editor's Print tab has ", h("strong", "Private link"), " on, your portfolio link in the PDF shows your phone number or email on the page, without asking: whoever has the PDF has them already. It's one link for every PDF, it never shows your street address, and it ends 90 days after the last PDF you made. If your number changes, it ends and the next PDF has a new one."],
        ),
        p("Links you send end after 7, 30 or 90 days, or when you choose End, which works within a few minutes. Forever is possible but not recommended: a link nobody remembers keeps working. What someone already saw or saved can't be taken back. The details are encrypted in a public file in your own account, and only the link can open it. Without an email that's public, requests need a device with notifications on. A notification waits up to 28 days for a device that's off, and a request is lost if you clear this site's data in your browser."),
        p("You can copy or download the whole file from the File tab while editing."),
      ] },
      { id: "tabs", title: "Tabs in resume.json", body: () => [
        p("The editor writes tabs for you. To write them by hand, or to show a file that stays in your repository, list them in your settings:"),
        codeBlock(TABS_EXAMPLE, "resume.json"),
        table(["Type", "Shows", "Needs"], [
          [code("markdown"), "Formatted text", [code("content"), " or ", code("url")]],
          [code("code"), "A code file, highlighted and never run", [code("content"), " or ", code("url"), "; ", code("language"), " is optional"]],
          [code("html"), "HTML, CSS and JavaScript, run as a page", [code("content"), " or ", code("url"), "; ", code("height"), " is optional"]],
          [code("embed"), "Another site, its official player, or a card that opens it", [code("url"), "; ", code("height"), " is optional"]],
          [code("link"), "Nothing here: the tab opens the address", code("url")],
        ]),
        ul(
          ["Every tab needs a ", code("label"), ", up to 24 characters. The first 8 tabs are used."],
          ["For text, code and HTML, ", code("url"), " must be a raw file on ", code("raw.githubusercontent.com"), " or ", code("gist.githubusercontent.com"), ". The tab then follows that file: change it there and the tab changes too."],
          ["Every address starts with ", code("https://"), ". ", code("height"), " is in pixels, from 200 to 2000 (640 if you leave it out)."],
          ["Text written as ", code("content"), " moves to a file of its own, beside resume.json, the next time you publish from the editor. The tab then has ", code("file"), " instead; leave it as it is."],
        ),
        note(h("strong", "HTML tabs run on their own."), " Their code can't read your portfolio's page, its storage or anyone's sign-in."),
      ] },
      { id: "import", title: "Import a JSON Resume", body: () => [
        p("Already have a resume.json from another tool? Open ", link(`${BASE_PATH}preview`, "Try it"), ", drop the file in, and choose Edit it. Unknown fields are kept as they are."),
      ] },
      { id: "accounts", title: "GitHub and Google as one account", body: () => [
        p("Signed in with one, open ", h("strong", "Account settings"), " from your avatar and connect the other (or accept the offer when you're signed in with both). Either sign-in then opens the same account, on any device."),
        ul(
          "Signing in to both is the proof they're yours. A matching email alone never links accounts.",
          "Your portfolio combines both: the copy saved last counts, section by section the first time you link them, or the one you choose in Account settings → Sources. Posts come from both; the same post in both shows its newer copy.",
          "Publishing writes to both by default, so the two stay the same. Both addresses show the same portfolio.",
          "Google's sign-in lasts an hour: publishing renews it in a small window that closes itself.",
        ),
        note("The link is stored privately in your own accounts (a secret gist and Drive's hidden app folder). This site has no database."),
      ] },
      ...(!AI_ENABLED ? [] : [{ id: "ai", title: "AI chat and Edit with AI", body: () => [
        p("Visitors can ask an AI about your portfolio from the ", h("strong", "Ask about …"), " button. In edit mode, ", h("strong", "Edit with AI"), " (the sparkles in the toolbar) turns requests like “add Python and move me to Berlin” into changes you accept or reject one by one."),
        ul(
          "The model (LFM2.5-1.2B, about 730 MB) runs on the visitor's own device: no account, no key, no shared limit, and nothing typed leaves the device.",
          "It downloads once, only when someone opens the chat, and is then saved in their browser. On mobile data it asks first.",
          "Fastest in Chrome and Edge (desktop and Android). Other browsers run it on one thread, which is much slower.",
          "It answers only from your portfolio, and says so when something isn't there. Edit with AI covers your name, title, bio, city, contact details, current job and skills.",
        ),
        note("Turn the visitor chat off in Site settings → Content → AI chat."),
      ] }]),
      { id: "drive", title: "Google Drive", body: () => [
        p("Share a ", code("resume.json"), " file, or a folder containing it, as ", h("em", "Anyone with the link"), ", then open ", code(`${host()}<file-or-folder-id>`), ". You can also paste the full Drive link into the box on the home page."),
        note("Someone else's file opens read-only. Sign in with Google to make a portfolio you can edit here. Site owners need a Google API key; see the README."),
      ] },
    ],
  },
];

// ---------------------------------------------------------------------------
// Reference (generated)
// ---------------------------------------------------------------------------

function isLeaf(node) {
  return node && typeof node === "object" && "type" in node && "desc" in node;
}

function typeLabel(node) {
  if (node.type === "enum") return node.values.map((v) => `"${v}"`).join(" · ");
  if (node.type === "array") return node.values ? `list: ${node.values.join(", ")}` : "list of text";
  if (node.type === "map") return `object: ${node.keys.join(", ")}`;
  if (node.type === "color") return "color";
  if (node.type === "tabs") return "list of tabs";
  if (node.type === "blocks") return "set by the editor";
  if (node.type === "number") return `number, ${node.min} to ${node.max}`;
  return node.type === "string" ? "text" : node.type;
}

function defaultLabel(node) {
  const d = node.default;
  if (d === "" || d === undefined) return null;
  if (Array.isArray(d) && !d.length) return null;
  return JSON.stringify(d);
}

function options(schema, path = []) {
  const out = [];
  for (const [key, node] of Object.entries(schema)) {
    if (key.startsWith("_")) continue;
    const at = [...path, key];
    if (isLeaf(node)) {
      const def = defaultLabel(node);
      out.push(h("div.docs-option", { id: `opt-${at.join("-")}` },
        h("div.docs-option-head", h("code.docs-option-name", at.join(".")), h("span.docs-option-type", typeLabel(node))),
        h("p", node.desc),
        def ? h("p.docs-option-default", "Default: ", code(def)) : null,
      ));
    } else {
      if (node._desc && path.length) out.push(h("h4.docs-subgroup", code(at.join(".")), " ", h("span", node._desc)));
      out.push(...options(node, at));
    }
  }
  return out;
}

const EXAMPLE = `"meta": {
  "theme": "even",
  "mz-portfolio-config": {
    "colors": { "accent": "#2f5d62", "prime": "#3b3a5a" },
    "text": { "tagline": "Your tagline", "sections": { "work": "Experience" } },
    "sections": { "order": ["about", "projects", "work"], "hide": ["references"] },
    "projects": { "layout": "grid", "github": "matched" },
    "animation": { "intro": "dissolve", "speed": 1 }
  }
}`;

const THEMES = ["even", "elegant", "flat", "kendall", "stackoverflow", "macchiato", "onepage", "professional"];

function referencePages() {
  const intro = { id: "reference", title: "Settings reference", body: () => [
    p("Everything here can be changed from ", h("strong", "Site settings"), " while editing, so you rarely need this page. It's the full list, for when you want to know exactly what an option does or edit the JSON by hand. Every option is optional."),
    codeBlock(EXAMPLE, "resume.json"),
    p("Resume themes: ", THEMES.map((t, i) => [i ? ", " : "", code(t)]), ". Any other name is looked up in the JSON Resume theme registry, falling back to ", code("even"), "."),
  ] };
  const groups = Object.entries(CONFIG_SCHEMA).map(([key, node]) => ({
    id: `cfg-${key}`,
    title: key,
    mono: true,
    body: () => [
      node._desc && !isLeaf(node) ? p(node._desc) : null,
      h("div.docs-options", isLeaf(node) ? options({ [key]: node }) : options(node, [key])),
    ],
  }));
  return [intro, ...groups];
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function renderDocs() {
  document.title = PAGES["/docs"].title;
  const groups = [...GUIDE, { group: "Reference", pages: referencePages() }];

  const navLinks = [];
  const nav = h("nav.docs-nav", { "aria-label": "Docs" },
    groups.map((g) =>
      h("div.docs-nav-group",
        h("p.docs-nav-title", g.group),
        h("ul", g.pages.map((pg) => {
          const a = h(`a${pg.mono ? ".is-mono" : ""}`, { href: `#${pg.id}`, dataset: { target: pg.id } }, pg.title);
          navLinks.push(a);
          return h("li", a);
        })),
      )),
  );

  // Phones: the nav folds into a "Contents" menu
  const contents = h("details.docs-contents", h("summary", svgIcon(ICONS.menu), "Contents"), nav);
  const wide = matchMedia("(min-width: 960px)");
  const syncOpen = () => {
    if (!contents.isConnected && contents.dataset.mounted) return wide.removeEventListener("change", syncOpen);
    contents.open = wide.matches;
  };
  syncOpen();
  contents.dataset.mounted = "1";
  wide.addEventListener("change", syncOpen);
  nav.addEventListener("click", (e) => e.target.closest("a") && !wide.matches && (contents.open = false));

  const article = h("article.docs-article",
    h("header.docs-intro",
      h("h1", "Docs"),
      h("p.docs-lead", "How mz-portfolio works, how to edit and publish, where your data lives, and every setting."),
    ),
    groups.map((g) =>
      h("section.docs-part", { "aria-label": g.group },
        h("p.docs-part-title", g.group),
        g.pages.map((pg) =>
          h("section.docs-section", { id: pg.id },
            h("h2", pg.mono ? code(pg.title) : pg.title, h("a.docs-anchor", { href: `#${pg.id}`, "aria-label": `Link to ${pg.title}` }, "#")),
            ...[].concat(pg.body()).filter(Boolean),
          )),
      )),
  );

  document.getElementById("app").replaceChildren(
    h("div.docs.docs-page",
      siteHeader("docs"),
      h("div.docs-layout",
        h("aside.docs-sidebar", contents),
        h("main.docs-body", { id: "main", tabindex: "-1" }, article),
      ),
    ),
  );

  // Highlight the section being read
  const sections = [...article.querySelectorAll(".docs-section")];
  const mark = () => {
    if (!article.isConnected) return removeEventListener("scroll", mark);
    let current = sections[0];
    const line = (document.querySelector(".docs-sidebar")?.getBoundingClientRect().bottom || 0) + 60;
    for (const s of sections) if (s.getBoundingClientRect().top < Math.max(140, line)) current = s;
    navLinks.forEach((a) => a.toggleAttribute("aria-current", a.dataset.target === current?.id));
    // keep the highlighted link visible in the sidebar's own scroll
    const side = document.querySelector(".docs-sidebar");
    const active = nav.querySelector("a[aria-current]");
    if (wide.matches && side && active) {
      const top = active.getBoundingClientRect().top - side.getBoundingClientRect().top + side.scrollTop;
      if (top < side.scrollTop + 40 || top > side.scrollTop + side.clientHeight - 60) side.scrollTop = top - side.clientHeight / 3;
    }
  };
  addEventListener("scroll", mark, { passive: true });
  if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
  requestAnimationFrame(mark);
}
