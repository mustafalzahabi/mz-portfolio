# Where the data lives, and the rules for changing it

For anyone (person or AI) changing how this app reads or saves data. Read it before touching `resume-file.js`, `files.js`, `storage.js`, `data.js`, `combine.js` or the settings schema in `config.js`.

## The one rule: `resume.json` is not ours

`resume.json` is the open [JSON Resume](https://jsonresume.org/schema) standard. We use it so that people who already have one find their portfolio ready. The same public gist is read by `registry.jsonresume.org`, by JSON Resume themes and by other tools. We are one reader and writer among several.

So, always:

1. **The file name stays `resume.json`,** in a public gist. That is where the registry looks too.
2. **Everything of ours goes in `meta["mz-portfolio-config"]`.** Never add a field anywhere else, even when the standard allows extra ones.
3. **Standard fields keep their standard meaning and type.** `meta.theme` is the registry's theme, `meta.version` is the standard's version, and `basics.image` is the resume's photo. A setting that only changes this site goes in our block (`profile.photo`, `text.tagline`, `resume.theme`).
4. **Publishing changes only what the person edited.** Unknown fields, empty fields and the order of the file stay as they were.
5. **Hiding never removes anything.** Hide changes this site only; Delete takes the data out. The file is public, so hidden is not private, and the app says so wherever something is hidden.
6. **Large text of ours goes in files beside it,** not inside. Other tools download the whole file.

`private/tests/resume-file.test.mjs` checks these against a copy of the official schema (`private/tests/fixtures/json-resume-schema.json`). If one fails, change the code, not the test.

## Every file we keep

All names are in `public/scripts/files.js` (images: `IMAGE_FILES` in `images.js`). No other code may make up a name.

| File | What it holds | GitHub | Google Drive |
|---|---|---|---|
| `resume.json` | The resume, and our settings in one block | One public gist | Folder `mz-portfolio`, public by link |
| `portfolio-photo.txt`, `portfolio-banner.txt`, `portfolio-project…` | Uploaded images | Same gist, as text (gists hold only text) | Same folder, as real image files |
| `portfolio-tab-<name>.txt` | The text of a custom tab | Same gist | Same folder |
| `<slug>.md` | A blog post | One gist each | Same folder |
| `portfolio-private-draft.json` | A draft saved to the account | One secret gist, shared by the three | Hidden app folder |
| `portfolio-private-account.json` | The GitHub and Google link | ″ | ″ |
| `portfolio-private-follows.json` | Followed blogs, when synced | ″ | ″ |

Things to know:

- **A tab is `.txt` even when it holds Markdown.** Any `.md` in the Drive folder is a blog post.
- **A secret gist is unlisted, not locked.** Anyone with its link can read it. Never put a password or a token in one.
- **An uploaded image is removed only by the publish that stops using it** (in Drive it goes to the trash). Uploading never removes one: the published page may still show it.
- **Never delete the private gist to remove one file.** The others are in it. `dropPrivate` in `storage.js` handles this.

Older versions used `mz-portfolio-draft.json`, `mz-portfolio-account.json` and `mz-follows.json`, each in its own gist. They are still read, and replaced on the next save.

In the browser (`localStorage`): `mz-editor-draft` is the draft of your published portfolio, `mz-editor-draft-local` one that isn't published yet, and `mz-editor-post-drafts` your unsaved posts, one draft for each (older versions kept only one, in `mz-editor-post-draft`; it is still read). `mz-portfolio-data-*` are cached portfolios, for 30 minutes.

## Two forms of a portfolio

The app doesn't work with the saved file directly. `public/scripts/resume-file.js` is the only place that converts:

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

- **Reading:** `data.js` (visitors), `storage.js` (the editor) and the "Try it" page all call `unpack()`.
- **Writing:** only `storage.js` writes, through `pack()`. It passes the file as last saved, which is how rule 4 is kept.
- **Downloads** use `exportFile()`: one self-contained file, with tab text inside.
- **Images already on a project** in someone's own file, and not changed here, stay where they were.
- **Projects have no id in the standard,** so images are kept by project name. Renaming a project here is fine. Renamed by another tool, it loses its images on this site.

## Changing the settings

- **A new setting:** add it to `CONFIG_SCHEMA` in `config.js`. Defaults, checks and the `/docs` page follow from it. A value equal to its default isn't saved. An empty list is a choice and is kept; empty text means the default.
- **A new default:** it changes every portfolio that never set it.
- **A renamed or moved setting:** read the old shape in `migrateLegacy()`. Old files are only rewritten when their owner publishes, so keep reading old shapes.
- **A shape an older version of the app would misread or lose:** also raise `CONFIG_VERSION` in `resume-file.js`. The editor refuses to open a file with a higher version than it knows, so an old open tab can't damage it.
- **Staging and production share people's real files.** A new saved shape must be released to production before anyone publishes from staging.

## GitHub and Google linked

`combine.js` makes one portfolio from the two copies.

- **First time:** section by section, the newest copy that has it.
- **After the linked account has published:** the newest copy counts alone, so a deleted section stays deleted. Such a copy has `sources` in our block (the two public addresses, never the email).
- **A section set to one place** in *Account settings → Sources* always comes from there, unless it's empty there.
- **"Couldn't read" is never "nothing there".** If a copy can't be read, the editor stops instead of opening without it.

## The server

The backend (`functions/` and `private/services/`) stores nothing. It finishes GitHub's sign-in, looks up sites for embed tabs, and builds link previews and RSS from the same public files (`post-meta.js`). With `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` set, it reads GitHub as this site's app (5,000 requests an hour instead of 60).

## Before you release

```bash
node private/tools/check.mjs
node --test
```

Then check that `https://registry.jsonresume.org/<github-user>` still shows a resume published from here.
