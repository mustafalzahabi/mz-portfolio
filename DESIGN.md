# DESIGN.md

How the interface looks and behaves, taken from the code. Read it before changing styles, components or wording. For architecture and data, see [AGENTS.md](AGENTS.md).

## Who it's for

- **Visitors** read a portfolio: often on a phone, often for a minute. Content first, nothing in the way.
- **Owners** edit their own page. It should feel like a word processor they already know.

**Principles**

1. **Phones first.** Base styles are for phones; wider screens add to them.
2. **Edit things where they show.** Text is typed in place, not in a form beside it.
3. **The preview is the result.** What an editor or the print preview shows is what visitors and paper get.
4. **Ten colors make everything.** Dark mode and every shade are generated from them.
5. **Nothing is lost by surprise.** Drafts save themselves, undo works everywhere, and removing something for good asks first.

## Screens

| Address | Screen |
|---|---|
| `/` | Home: what it is, and ways to start |
| `/<id>` | Portfolio: header, tabs, sections |
| `/<id>/project/<slug>` | A project |
| `/<id>/blog`, `/<id>/blog/<slug>` | Posts, and a post |
| `/<id>/tab/<slug>` | A custom tab |
| `/<id>/resume` | The resume window |
| `/edit`, or any page ending in `/edit` | Edit mode |
| `/resume/edit`, `/edit/post` | Your resume in the editor, and a new post |
| `/preview` | Try it without an account |
| `/docs` | Guide and every setting |

**Moving around a portfolio:** tabs in the header (Profile, Blog, then the owner's own). Sections have a bar at the bottom on phones and dots at the right from 900 px.

## Colors

`public/styles/style.css` holds ten light-mode colors, following [TwOP](https://github.com/hamuda8/TwOP-Architecture). They're the only place a color may be written; `check.mjs` fails otherwise. Resume themes, the logo and GitHub's language colors are the exceptions.

| Token | Default | For |
|---|---|---|
| `--base` | `#f7f5f2` | Page background |
| `--core` | `#1f1d1a` | Text, icons |
| `--accent` | `#2f5d62` | Main buttons, links, selection |
| `--variant` | `#6c5c91` | Hover, focus, pressed |
| `--surface` | `#c6dfd7` | Cards, banners |
| `--depth` | `#6f9e96` | Borders, dividers |
| `--optimal` | `#3f8f5f` | Success |
| `--risky` | `#b07a1f` | Warning |
| `--fatal` | `#b4483f` | Error |
| `--prime` | `#3b3a5a` | Brand, hero, large type |

- **In styles, use the outputs, not the inputs:** `--color-b`, `--color-c`, `--color-a` and so on switch between light and dark by themselves.
- **For shades, use the mixes that exist:** `--card`, `--well`, `--line`, `--line-soft`, `--line-strong` (form fields), `--ink-muted`, `--ink-soft`, `--tint-*`. New ones must be a `color-mix()` of the outputs.
- **Text on the accent is `--on-a`, and accent-colored text is `--ink-a`.** Owners choose their own accent, and these two stay readable on any.
- **Balance:** about half canvas, 40% structure, 10% action.
- **Paper stays light** in dark mode: the resume and print pages use the light palette.

Theme mode is auto, light or dark. A visitor's choice is remembered.

## Type, shape and motion

| | |
|---|---|
| Fonts | System fonts only: `--font-sans`, `--font-mono`. An owner can pick sans, serif or mono. Nothing is downloaded |
| Body | `1rem`, line height 1.6. Headings 1.2, usually sized with `clamp()` |
| Text size | Multiplied by `--font-scale` (0.85 to 1.25), so use `rem` |
| Corners | `--radius` (0, 0.375, 0.75 or 1.25rem; default 0.75), `--radius-sm`, and `999px` for pills |
| Width | `--content-width` 72rem, `--reading-width` 44rem, `--gutter` 1 to 2rem |
| Depth | `--shadow`, `--shadow-lg`, `--glow` |
| Motion | `--transition` 0.2s for controls, `--anim-duration` 0.5s with `--anim-ease` for content |

Owners change colors, font, size, corners and motion in their settings. **Never hard-code a value that has a token.**

Icons are inline SVG strokes from `scripts/icons.js`, in the text's color. No emoji as icons.

**The installed app's icons** are the bolt on the banner's gradient: rounded for desktops, to the edges (`maskable`) for phones, which cut their own shape. The shortcuts in `manifest.json` have one each. They're drawn by `private/tools/render-icons.mjs`; never edit the PNGs by hand.

## Responsive behavior

- **600 px:** two columns where there's room.
- **900 px:** desktop. Section dots, side panels, the full editor. This is the main switch, also in scripts: `phone()` in `edit/ribbon.js` is true below it.
- A few pages add their own steps between 640 and 1200 px. Prefer 600 and 900 for new work.
- Nothing scrolls sideways except rows made for it, such as the section bar.
- Fixed bars leave room for phone notches with `env(safe-area-inset-*)`.
- **Hover is an extra,** inside `@media (hover: hover)`. Everything must work without it.

## Components

Reuse these before making anything new.

| Need | Use | From |
|---|---|---|
| Any element | `h()`, `svgIcon()` | `utils.js` |
| Button | `.btn` with `.btn-primary` or `.btn-ghost`; `.link-btn` | `global.css` |
| Text field | `.input` | `global.css` |
| Choice from a list | `selectMenu()`, not a native `<select>` | `ui.js` |
| Menu on a button | `dropdown()` | `account.js` |
| Card, tag, filter, badge | `.card`, `.tag`, `.chip`, `.badge` | `global.css` |
| Short message | `toast(text, "info" or "error")` | `utils.js` |
| A question | `ask()` for yes or no, `choiceDialog()` for more | `utils.js` |
| Loading | A skeleton in the page's own shape (`.sk`) | `status.css` |
| Not found, limit reached, offline, error | One layout for all | `views/status.js` |
| Editor window | `createDocWindow()` | `edit/window.js` |
| Ribbon | `createRibbon()`, `rbGroup()`, `rbButton()`, `rbMenu()` | `edit/ribbon.js` |
| Small edit box beside something | `editPopover()` | `edit/popover.js` |
| Dates | The date picker | `edit/datepicker.js` |

**Never use the browser's `alert`, `confirm` or `prompt`.**

## The editors

The portfolio, resume, blog post and tab editors share one window, laid out like Word: title bar, ribbon, navigation pane, the page itself, status bar. They must look and work the same, and differ only where the content does.

**Where a control goes.** Judge each one by where people look for it; there's no rule that everything belongs in the ribbon.

- **On the page:** adding something right there (a `+`), removing a small item (a `×`), replacing a picture (a camera on it).
- **In the ribbon:** what acts on the thing you picked (move, duplicate, delete, hide), and the site's look.
- **In one place only.** Two ways to the same control is clutter. Shortcuts are the exception.

**Settled choices, please keep them:**

- `<` goes back one page. `×` on the title bar closes the editor.
- `×` on a tab deletes a tab the owner added. Built-in tabs, such as Blog, are hidden with an eye instead.
- `+` adds a tab at once, with its name ready to type. The name in the tab and in the page's heading follow each other as you type.
- Everything hidden comes back from *View → Hidden*.
- Writing modes (Write, Markdown, HTML, Website) are switched in the title bar only.
- Print controls live in the *Print* tab. The preview decides the page breaks, and paper follows it.
- **Hide and Delete are different.** Hide only affects this site and says so; Delete takes the data out.
- **Who can see a contact detail** (*Everyone* or *On request*) is chosen in the small box that opens when you tap the detail, beside its value. Who was given access (private links and requests) is in *Account settings → Contact details* only: approving a request and making a link are the same thing, and look the same in the list. The link in the PDF is switched on in the *Print* tab, and listed there too.
- **Asking for a detail takes one field,** the visitor's email address, or none when the request is an email. Recruiters don't fill in forms: don't add fields.

## Behavior

- **Saving:** the draft is kept as you type, and the title bar shows its state. Publishing is a separate, deliberate step.
- **Undo** covers every edit, including deleting. Small deletions happen at once; deleting a tab that has content asks first.
- **Waiting:** show it on the button that was pressed, or as a skeleton. Don't block the page.
- **Errors:** say what happened and what to do, near the thing that failed.
- **Animations** never delay reading and can be skipped.

## Words

- Short, plain sentences. Say what a button does: "Publish", "Hide on paper".
- **Resume and portfolio are different things.** Don't use one for the other.
- **A tab is a "tab"**, not a "page".
- Say who can see something when it matters: public, unlisted, or on this device.

## Accessibility

- **Contrast:** at least 4.5:1 for text and 3:1 for field borders. *Design → Colors* reports it for the owner's palette, in light and dark.
- **Targets:** 44 px for main controls on touch screens. Ribbon buttons on desktop may be smaller. Never below 24 px.
- **Keyboard:** everything works without a mouse, with a visible focus ring. Shortcuts come from `edit/shortcuts.js`, which also fills the tooltips, the shortcuts window and the docs. Don't take the browser's own shortcuts.
- **Screen readers:** real buttons, links, headings and landmarks; a label on every icon-only button; toasts are announced.
- **Reduced motion:** intro animations are off and transitions are cut when the visitor asks for it. Every new animation needs this.
- **Phone fields:** 16 px text or larger, so iOS doesn't zoom in.

## Changing the design

| To change | Go to |
|---|---|
| A color, size or shadow used everywhere | The tokens in `style.css` |
| Shared pieces | `global.css`, `ui.css` |
| One area | The stylesheet with its name: `header`, `sections`, `projects`, `blog`, `navbar`… |
| Editors | `edit.css`, loaded only with the editor |
| Something owners may choose | `CONFIG_SCHEMA` in `config.js`, then read it in `applyStyleConfig()` or the component |

Then:

1. Look at it at about 390 and 1280 px, in light and dark.
2. Try it with the keyboard, and with reduced motion on.
3. Try another palette, so nothing depends on the default colors.
4. Follow the steps under *Generated parts* in [AGENTS.md](AGENTS.md#generated-parts-dont-edit-by-hand).

There are no visual regression tests in the repository. The pictures in `public/assets/images/screenshots/` are only for the README; replace them when the interface changes noticeably. They show placeholders ("Full name", "Company name") at 1440 × 900 (the phone at 390 × 844, twice as sharp), never a name someone could have.
