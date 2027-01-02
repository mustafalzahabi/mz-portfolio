# AGENTS.md

How this project works and how to change it safely. For setup, see [README.md](README.md). For the interface, see [DESIGN.md](DESIGN.md).

Three rules matter more than the rest:

1. **`resume.json` isn't ours.** It belongs to the person, and other sites read it. Follow the [data rules](#data-rules) before touching anything that reads or saves a portfolio.
2. **Visitors never download the editor.** Code that visitors load must not `import` from `scripts/edit/`.
3. **Everything in `public/` is online.** No secrets, drafts, tests or tools in there.

## Overview

- **What it is:** a single-page web app that shows a portfolio (profile, projects, blog, resume) and lets its owner edit it on the page.
- **Who uses it:** visitors who read a portfolio, and owners who edit theirs.
- **Where the data is:** in the owner's own GitHub gists or Google Drive. There is no database, and the backend stores nothing.
- **AI features are built but switched off:** `AI_ENABLED = false` in `public/scripts/config.js`. Leave it off unless asked.

## Technology

| | |
|---|---|
| Frontend | HTML, CSS and JavaScript modules. No framework, no build, no npm packages |
| Backend | A small worker on Cloudflare Pages ("advanced mode") |
| Runtime for tools and tests | Node.js 20.11+ (CI uses 22), with no `package.json` |
| Tests | Node's own test runner |
| Lint | ESLint 9 through `npx`: real mistakes only, no style rules. No formatter |
| Outside services | GitHub API and gists, Google Drive API and sign-in, jsonresume.org for themes that aren't built in |

**Don't add dependencies.** Markdown, syntax highlighting, LaTeX and YAML frontmatter have small converters of our own.

## Structure

The layout follows [TwOP Architecture](https://github.com/hamuda8/TwOP-Architecture) (vanilla template).

| Path | What belongs there | Not there |
|---|---|---|
| `public/` | Everything the browser downloads | Secrets, tests, tools, server code |
| `public/scripts/` | The app that visitors load, and shared helpers | Editing code |
| `public/scripts/edit/` | The editor. Reached only through `scripts/editing.js` | Anything a visitor needs |
| `public/scripts/views/` | Home, docs, "Try it", status pages, account settings | |
| `public/scripts/resume/` | Resume rendering, `themes/` (9 built in) | |
| `public/scripts/animations/`, `ai/` | Intro animations; the AI chat (switched off) | |
| `public/styles/` | `style.css` (tokens, imports the rest). `edit.css` and `ai.css` load on demand | Colors outside the tokens |
| `public/markup/` | `sandbox.html` runs people's HTML demos, isolated; `error.html` | |
| `public/assets/images/` | `logo.svg`, and by use: `icons/` (installed app), `shortcuts/` (its long-press menu), `themes/` (previews of our own resume themes), `screenshots/` (README only) | Images people upload: those are in their own files |
| `public/_worker.js` | One line that starts `private/app.js`. Cloudflare Pages needs it here and never serves it | Any logic |
| `private/app.js` | Backend entry point: which route answers a request | |
| `private/routes/` | Read the request, return the answer | Logic: it goes in `services/` |
| `private/services/` | Backend logic: `github-login`, `embed-lookup`, `push` (contact requests), `post-meta` (link previews and RSS), `site-meta` (what search engines read of home and docs) | |
| `private/helpers/` | What several routes share | |
| `private/tools/` | `dev-server.mjs`, `check.mjs`, `render-icons.mjs`, `new-contact-requests-key.mjs` | |
| `private/tests/` | Unit tests, with data in `fixtures/` | |
| `private/experimental/` | An earlier AI assistant, and the AI lab page. Unused, not linted | |

**Must stay at the root:** `wrangler.toml`, `eslint.config.mjs`, `.github/`, `.gitignore`.

**Don't add a `functions/` folder.** Cloudflare Pages ignores it while `public/_worker.js` exists.

**`private/` means "not served", not "secret".** The repository is public on GitHub.

### Where to start reading

Every file starts with a comment that says what it's for. The main path:

```
index.js → app.js            routing, loading, putting a page together
  router.js                  address → view, and GitHub or Drive
  data.js → api.js           loads resume.json, repos and posts
  resume-file.js             the saved file ⇄ what the app works with
  contact.js                 contact details that aren't public
  passes.js → ask.js         letting someone see them: private links and requests
    contact-access.js        the owner's side of it
  merge.js                   resume + GitHub → the view model (pure)
  components.js              view model → page
  config.js                  every setting: default, checks, docs
editing.js → edit/mode.js    the editor, when the owner needs it
  edit/core.js               draft, undo, publishing
  storage.js                 saves to GitHub or Drive (github.js, google.js)
```

## Instruction files

- **`AGENTS.md`** (this file) applies to the whole repository. Read it before any change.
- **`DESIGN.md`** applies to the interface. Read it before changing styles, components or wording.
- **The comment at the top of a file** applies to that file and is more specific than this one. Read it before editing, and update it when it stops being true.

There are no nested instruction files and no dedicated instructions folder.

## Commands

```bash
node private/tools/dev-server.mjs [port] [--posts <folder>]   # http://localhost:8000
npx wrangler pages dev public                                 # also runs the backend
node --test                                                   # all tests, with the static checks
node --test private/tests/resume-file.test.mjs                # one file
node private/tools/check.mjs                                  # static checks only
node private/tools/check.mjs --fix                            # rewrites the generated lists
node private/tools/render-icons.mjs                           # redraws the installed app's icons (needs Chrome)
npx --yes eslint@9
npx wrangler pages functions build --build-output-directory public --outdir <temporary folder>   # does the backend compile?
```

There is nothing to install or build.

## Conventions

**Seen everywhere in the code:**

- ES modules, 2-space indent, double quotes, semicolons, `const` unless it changes.
- **Build DOM with `h("tag.class", { props }, ...children)`** from `utils.js`. It sets text safely and drops unsafe links.
- **`innerHTML` only for output of our own Markdown converter, or fixed markup of ours.** Never for someone's raw text.
- Pure logic (no DOM, no network) goes in its own module, so Node can test it: `merge.js`, `combine.js`, `editor-core.js`.
- Comments say why. Section builders are named `build<Name>(vm, cfg, ctx)`.
- Icons come from `icons.js`; file names people see in their GitHub or Drive come from `files.js`; shortcuts from `edit/shortcuts.js`.
- Logs go through `log.js` (silent without `?debug=1`).

**In the interface:** no browser `alert`, `confirm` or `prompt`. Use `toast`, `ask` or `choiceDialog` from `utils.js`. More in `DESIGN.md`.

**Errors:** say what happened and what to do next. "Couldn't read" is never treated as "nothing there".

## What loads when

| Loaded | What |
|---|---|
| On every page | `index.js` and all it imports, `style.css` and its parts |
| For the owner, and in "Try it" | `scripts/edit/`, `edit.css`, through `editing.js` |
| When opened | The resume window and its themes, the docs, account settings |
| Only with AI on | `scripts/ai/`, `ai.css` |

**Saved files come first.** After one visit, `sw.js` opens the app from its saved copy, without waiting for the network, and offline. For people who are signed in or installed the app, that includes the editor, the resume window and the docs.

- A file is saved only if its fingerprint is this version's, so old and new files never mix, even while a deploy is spreading.
- After a deploy, the next visit fetches the changed files and reloads itself once, unless the page is already in use: then the visit after it is new.
- Save through `save()` in `sw.js`, not `cache.put()`: Chrome 159 refuses to save over an entry that's there.
- Never save a redirected answer as it is: browsers refuse to show one as a page, and Cloudflare Pages redirects every `.html` address.
- A new page in `public/` that isn't the app goes in `OTHER_PAGES`.

**Nothing may feel stuck.** What a click needs is asked for ahead when that's safe (the editor's `prepare()` in `edit/mode.js`), and anything that can take longer goes through `showWorking()` in `utils.js`.

Use `import()` for anything a visitor may not need. `check.mjs` fails when visitors would load the editor, the AI or the resume themes.

### GitHub's request limit

A visitor who isn't signed in gets 60 GitHub API requests an hour, for all portfolios together. A first visit uses about three: the user, their repositories and their gists.

- **File contents come from the raw hosts,** which don't count: gists and READMEs. Don't add an API request to a visitor's page when a raw address has the answer.
- `api.js` asks again with ETags. `data.js` keeps each portfolio for a week: the saved copy shows at once, and `app.js` refreshes it behind the page.
- **When the limit is reached,** the saved copy shows, or a countdown when there is none.

## Generated parts: don't edit by hand

`node private/tools/check.mjs --fix` writes both of these:

- the preload list in `public/index.html`, between `preload:start` and `preload:end`
- the version in `public/index.html` (`mz-version`), and the top of `public/sw.js`: the same version, and a fingerprint of each file it saves, in `urlsToCache` (everyone) and `restOfApp` (people who are signed in or installed the app)

**After changing something in `public/`:**

1. Changed a stylesheet: raise its `?v=` in `style.css` (or in `scripts/styles.js` for `edit.css` and `ai.css`).
2. Run `check.mjs --fix`, after **any** change. Without it the tests fail, and people with a saved copy wouldn't get the change.

## Data rules

Read this before touching `resume-file.js`, `files.js`, `storage.js`, `data.js`, `combine.js` or the settings schema in `config.js`.

`resume.json` is the open [JSON Resume](https://jsonresume.org/schema) standard. People who already have one should find their portfolio ready. The same public gist is read by `registry.jsonresume.org`, by resume themes and by other tools.

1. **The file name stays `resume.json`,** in a public gist.
2. **Everything of ours goes in `meta["mz-portfolio-config"]`.** Never add a field anywhere else, even where the standard allows it.
3. **Standard fields keep their standard meaning and type.** `meta.theme` is the registry's theme, `meta.version` the standard's version, `basics.image` the resume's photo. A setting that only changes this site goes in our block (`profile.photo`, `text.tagline`, `resume.theme`).
4. **Publishing changes only what the person edited.** Unknown fields, empty fields and the order of the file stay as they were.
5. **Hiding never removes anything.** Hide changes this site only; Delete takes the data out. The file is public, so hidden isn't private, and the app says so wherever something is hidden. For contact details, "On request" is private.
6. **Large text of ours goes in files beside it.** Other tools download the whole file.

`private/tests/resume-file.test.mjs` checks these against the official schema. If one fails, change the code, not the test.

### Every file we keep

Names come from `public/scripts/files.js` (images: `IMAGE_FILES` in `images.js`). No other code may make up a name.

| File | Holds | GitHub | Google Drive |
|---|---|---|---|
| `resume.json` | The resume, and our settings in one block | One public gist | Folder `mz-portfolio`, public by link |
| `portfolio-photo.txt`, `portfolio-banner.txt`, `portfolio-project…` | Uploaded images | Same gist, as text (gists hold only text) | Same folder, as real images |
| `portfolio-tab-<name>.txt` | A custom tab's text | Same gist | Same folder |
| `<slug>.md` | A blog post | One gist each | Same folder |
| `portfolio-private-draft.json` | A draft saved to the account | One secret gist, shared by these five | Hidden app folder |
| `portfolio-private-account.json` | The GitHub and Google link | ″ | ″ |
| `portfolio-private-follows.json` | Followed blogs, when synced | ″ | ″ |
| `portfolio-private-contact.json` | Contact details that are "on request" | ″ | ″ |
| `portfolio-private-passes.json` | Who may see them: each pass with its key, and the requests already answered | ″ | ″ |
| `portfolio-pass-<id>.txt` | A pass: details encrypted for one person | One public gist, shared by these two | Folder `mz-portfolio` |
| `portfolio-contact.json` | The devices that take contact requests. Only there while some do | ″ | ″ |

- **A tab is `.txt` even when it holds Markdown.** Any `.md` in the Drive folder is a blog post.
- **A secret gist is unlisted, not locked.** Never put a password or token in one.
- **An uploaded image is removed only by the publish that stops using it.** Uploading never removes one: the published page may still show it.
- **Never delete the private gist to remove one file.** The others are in it; `dropPrivate` in `storage.js` handles this.
- **Older names are still read** (`mz-portfolio-draft.json`, `mz-portfolio-account.json`, `mz-follows.json`, each in its own gist) and replaced on the next save.

In the browser's `localStorage`: `mz-editor-draft` is the draft of a published portfolio, `mz-editor-draft-local` one that isn't published yet, and `mz-editor-post-drafts` the unsaved posts, one draft each (the older `mz-editor-post-draft` is still read). `mz-portfolio-data-*` are cached portfolios, for a week. `mz-passes` are the passes a visitor has or asked for, and `mz-push-device` says this browser takes requests; the requests themselves wait in IndexedDB, `mz-asks`.

### Contact details on request

An email, phone number or street address can be "on request" instead of public. `public/scripts/contact.js` has the rules, `storage.js` applies them.

- **The value is never in `resume.json`,** only the fact: `contact.onRequest: ["phone"]` in our block. The value is in the owner's private file.
- **The private file is saved first,** so a detail is never lost between the two. If it can't be saved, nothing is published.
- **If it can't be read, the editor stops.** Marked with no value found means "unknown", not "deleted": what's stored stays.
- **The editor has the real values, everything else doesn't.** `app.js` takes them out before drawing a page outside the editor. The owner's own print keeps them, unless switched off in the Print tab.
- **No list means the owner was never asked,** which happens once, at the publish that would put a phone number or street address in the file. An empty list means "everyone".
- **Older gist versions keep what was published.** `replaceGist()` moves the portfolio to a new gist and deletes the old one. It's only done when the owner says so.

### Passes: letting someone see them

There is one way to give access, a **pass**: a public file, encrypted, and a key that only one person has. `passes.js` has the format, `contact-access.js` the owner's side, `ask.js` the visitor's.

- **A private link** carries the key after `#see=`, which browsers never send to a server. The page takes it out of the address and keeps it in that browser.
- **A request** has one field, the visitor's email address, which is also where the answer goes. Approving makes a new pass and writes the email with its link, which the owner sends. It never opens anything in the browser that asked: nobody checked the address, so reading that inbox is the proof.
- **The PDF** the owner prints can carry a pass in its portfolio link (`use: "resume"` in the list; `linksWithPass()`), the same for everyone. It shows only what the PDF shows, never the street address. It ends after 90 days unless a new PDF is made, and when a detail changes the old link ends and a new one is made, so an old PDF never shows a new number.
- **How a request travels:** encrypted in the visitor's browser for each of the owner's devices → `POST /api/ask`, which signs it and hands it to the browser's push service → `sw.js`, which stores it and notifies. We keep nothing: a request the devices never get is gone after 28 days.
- **The list is saved before the pass, and a pass is taken out before its line in the list.** There must never be one its owner can't see and end.
- **Ending deletes the file,** in both accounts when linked, or says it couldn't. Google sign-ins last an hour, so whatever ends one calls `signInToBoth()` first, from the click. Read passes with `readPublicFile()`: it always asks for the current one. The service worker never keeps them.
- **After a publish that changes a detail,** `refreshPasses()` encrypts the new value again for everyone who has a pass.
- **No device takes requests, or no `CONTACT_REQUESTS_KEY`:** there is no form: an email to the owner is written, with the request in its link (`/?requests#ask=`). It opens in the app on any device and is approved the same way. Only when the email isn't public either do visitors get a link to a profile.
- **A browser without notifications isn't an error.** Say how requests arrive there instead, without a warning.

### Saved form and app form

Only `public/scripts/resume-file.js` converts between them:

```
resume.json + files  ── unpack() ──▶  what the app edits and shows
                     ◀── pack() ───
```

| | Saved | In the app |
|---|---|---|
| Project images | `config.projects.images["Project name"] = [url, …]` | `project.image`, `project.images` |
| Tab text | `tab.file`, and the file beside it | `tab.content`, or `tab.url` for visitors |
| Version of our block | `config.version` | Not there |
| Date | `meta.lastModified`, set on publish | As it was |

- **Reading:** `data.js` (visitors), `storage.js` (the editor) and "Try it" all call `unpack()`.
- **Writing:** only `storage.js`, through `pack()`, with the file as last saved. That is how rule 4 is kept.
- **Downloads** use `exportFile()`: one file, with the tab text inside.
- **Projects have no id in the standard,** so images are kept by project name. Renaming a project here is fine. Renamed by another tool, it loses its images on this site. Images already on a project in someone's own file, and not changed here, stay where they were.

### Changing the settings

- **New:** add it to `CONFIG_SCHEMA` in `config.js`. Its default, checks and `/docs` entry follow. A value equal to its default isn't saved. An empty list is a choice and is kept; empty text means the default.
- **New default:** it changes every portfolio that never set it.
- **Renamed or moved:** read the old shape in `migrateLegacy()`, for good. Files are only rewritten when their owner publishes.
- **A shape an older version of the app would misread or lose:** also raise `CONFIG_VERSION` in `resume-file.js`. The editor refuses a file with a higher version than it knows, so an old open tab can't damage it.
- **Staging and production share people's real files.** Release a new saved shape to production before anyone publishes from staging.

### GitHub and Google linked

`combine.js` makes one portfolio from the two copies.

- **First time:** section by section, the newest copy that has it.
- **After the linked account has published:** the newest copy counts alone, so a deleted section stays deleted. That copy has `sources` in our block: the two public addresses, never the email.
- **A section set to one place** in *Account settings → Sources* always comes from there, unless it's empty there.
- **If a copy can't be read, the editor stops** instead of opening without it.
- **The editor's `source` has `parts` and no `id`.** Ask `isPublished()` whether there is a portfolio, and try what you add with one account and with both.

## Backend

`public/_worker.js` → `private/app.js` → `private/routes/` → `private/services/`

| Path | Route | Service |
|---|---|---|
| `/api/auth/login`, `/api/auth/callback` | `auth.js` | `github-login.js` |
| `/api/embed?url=` | `embed.js` | `embed-lookup.js`: what a tab needs to show another site |
| `POST /api/ask` | `ask.js` | `push.js`: passes a contact request to a push service. Only to the four real ones, and a few an hour |
| `/<user>/feed.xml` | `page.js` | `post-meta.js`: RSS |
| Everything else | `page.js` | The file, or `index.html`. Fills in the public Google settings, and for crawlers the link previews (`post-meta.js`) and the site's own pages (`site-meta.js`) |

- **A new route:** a function in `routes/` that takes `{ request, env, waitUntil }` and returns a `Response`, and its path in `app.js`.
- **Home and docs text for search engines** is `public/scripts/site-text.js`, shared with the pages. A new page of our own goes in its `PAGES`, and in `public/sitemap.xml`.
- `public/_routes.json` lists the paths that skip the backend. A new folder of files in `public/` belongs there too.
- `public/_headers` applies to files, not to answers the backend makes itself: those set their own headers.
- With the GitHub variables set, it reads GitHub as this site's own app: 5,000 requests an hour instead of 60.
- **It can import pure modules from `public/scripts/`.** Those must not touch the DOM when they load.

## Security and privacy

- **Secrets:** `GITHUB_CLIENT_SECRET` and `CONTACT_REQUESTS_KEY`, read on the server from Cloudflare's settings. The public half of `CONTACT_REQUESTS_KEY` goes into the page. It's the same in Production and Preview, which read the same portfolios. Don't replace it: every owner would have to switch requests on again. Locally in `.dev.vars`, which is git-ignored. Never commit or print its values.
- **The two Google values are public** and end up in the page. The key is restricted to the site's domain.
- **Sign-in tokens** stay in the browser's `localStorage` and go only to GitHub or Google. Never log them. GitHub access is `gist`; `public_repo` is asked for only to save a README.
- **The content security policy is in two places:** `public/_headers` and the `<meta>` in `public/index.html`. Change both. Inline scripts and event attributes are blocked, and `check.mjs` looks for them.
- **People's HTML demos** run in `markup/sandbox.html`, in a frame that can't reach the page, its storage or its cookies.
- **`/api/embed` never relays a site.** It reads headers and a little metadata, only over `https`, only for our own pages, and refuses private network addresses. A site that doesn't allow framing gets a card.
- **Never publish a person's email.** Linked accounts are matched by signing in to both, never by address.

## Tests

- One file per subject in `private/tests/<subject>.test.mjs`, on Node's test runner.
- They cover pure logic, the backend and the static checks. **There are no browser tests in the repository:** check interface changes in a browser, at phone and desktop width.
- **Add or update a test** when you change data, settings, Markdown, routes or anything pure.
- **After a print change,** compare a real PDF from the Print button with the preview, on more than one theme and paper size.

## Git and releases

- Work on `release/staging`, the default branch. It deploys to <https://release-staging.mz-portfolio.pages.dev>.
- Production is `release/production`, updated through a pull request.
- Commit messages follow Conventional Commits, with a subject that says what changed for the person: `fix(print): the PDF breaks where the preview does`.
- **Commit only your own files, by path.** Others work in this repository; never use `git add -A`.
- **CI** (`.github/workflows/test.yml`) runs the tests and the linter on every push and pull request.
- Roll back by reverting the commit, or by picking an earlier deployment in Cloudflare Pages. A revert doesn't undo files people published meanwhile, which is why saved shapes need the care above.

## Before you finish

1. Read the top comment of each file you change, and the rules above that apply.
2. Follow the pattern that's there, with the smallest change that does the job.
3. Add or update tests.
4. If you changed `public/`, do the steps under [Generated parts](#generated-parts-dont-edit-by-hand).
5. Run `node --test` and `npx --yes eslint@9`.
6. Look at the change in a browser if it's visible, at phone and desktop width.
7. If you changed how data is saved, check that `https://registry.jsonresume.org/<github-user>` still shows a resume published from here.
8. Never publish to someone's real portfolio to test. Use `/preview`.
9. Update these documents if they stopped being true.
10. Say what you didn't check.
