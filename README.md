# mz-portfolio

A mobile-first portfolio with projects, a blog and a printable resume, edited right on the page and saved to your own GitHub or Google Drive. It turns an existing [JSON Resume](https://jsonresume.org/) into a full site, with no account on our side and no database.

Plain HTML, CSS and JavaScript: no framework, no build step, no dependencies.

**Live:** <https://mz-portfolio.pages.dev> · **Guide and every setting:** <https://mz-portfolio.pages.dev/docs>

![Home page](public/assets/images/screenshots/home.png)

## What it does

- **Portfolio at `/<github-username>`** or `/<google-drive-id>`, from a public `resume.json` and your GitHub repos.
- **Editing on the page**, with drafts, undo and publishing. `/preview` lets anyone try it without an account.
- **Blog** at `/<id>/blog`, written on the site or in any Markdown editor: each post is a public gist or a Drive file. With series, tags, search and RSS.
- **Contact details on request:** an email, phone number or street address can stay out of the public file. You give them to someone with a private link that ends when you choose, visitors ask with just their email address and you approve in the app, and your own PDF can link to a page that shows them. Everything is encrypted, and nothing is kept on our side.
- **Resume** in 9 built-in themes, or any jsonresume.org theme, with a print preview that matches the PDF.
- **Custom tabs:** text, HTML demos (sandboxed) and other websites.
- **Light and dark mode** generated from ten colors, offline support, and link previews.

<details>
<summary>More screenshots</summary>

![A portfolio, as visitors see it](public/assets/images/screenshots/portfolio.png)

![The blog, with its series and tags](public/assets/images/screenshots/blog.png)

![Editing the same portfolio on the page](public/assets/images/screenshots/editing.png)

![The resume editor](public/assets/images/screenshots/resume.png)

<img src="public/assets/images/screenshots/editing-mobile.png" alt="Edit mode on a phone" width="300">

</details>

## Requirements

- Node.js 20.11 or newer (CI uses 22). There is nothing to install.
- Only to run the backend locally: [Wrangler](https://developers.cloudflare.com/workers/wrangler/), run through `npx`.

## Start

```bash
git clone https://github.com/mustafalzahabi/mz-portfolio.git
cd mz-portfolio
node private/tools/dev-server.mjs          # http://localhost:8000
node private/tools/dev-server.mjs 8080     # another port
node private/tools/dev-server.mjs --posts <folder>   # preview unpublished .md posts at /preview/view/blog
```

The dev server serves `public/` the way Cloudflare Pages does, but doesn't run the backend. To test GitHub sign-in or embeds locally:

```bash
npx wrangler pages dev public
```

## Settings

The site works without any of these; each one turns a feature on. Locally, put them in a `.dev.vars` file at the root (git-ignored). In production, set them in Cloudflare Pages under *Settings → Variables and secrets*, for both Production and Preview.

```ini
GITHUB_CLIENT_ID=your-oauth-app-id
GITHUB_CLIENT_SECRET=your-oauth-app-secret
GOOGLE_API_KEY=your-browser-key
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
CONTACT_REQUESTS_KEY={"kty":"EC",…}
```

| Variable | Turns on | Secret? |
|---|---|---|
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | "Sign in with GitHub", and a higher GitHub limit for link previews and RSS | The secret is: encrypt it |
| `GOOGLE_API_KEY` | Portfolios stored in Google Drive | No, it ends up in the page: restrict it (below) |
| `GOOGLE_CLIENT_ID` | "Sign in with Google" (needs the API key too) | No |
| `CONTACT_REQUESTS_KEY` | Contact requests as notifications. Without it they come by email, and private links still work | Yes: encrypt it |

<details>
<summary>Creating the GitHub app</summary>

1. On GitHub, open *Settings → Developer settings → OAuth Apps → New OAuth App*.
2. Set the callback URL to `https://<your-domain>/api/auth/callback`, and add one for each domain you use.
3. Generate a client secret, save both values in Cloudflare Pages, then redeploy.

Without it, people can still sign in with a personal access token.

</details>

<details>
<summary>Creating the Google key and client</summary>

1. In Google Cloud Console, enable the **Google Drive API** and create an **API key**. Restrict it to your domain (HTTP referrers) and to the Drive API.
2. Configure the **OAuth consent screen** with the scopes `.../auth/drive.file` and `.../auth/drive.appdata`.
3. Create an **OAuth client ID** of type *Web application*. Add each site root, e.g. `https://your-domain` and `http://localhost:8000`, to both *Authorized JavaScript origins* and *Authorized redirect URIs* (there with a final `/` as well).

</details>

<details>
<summary>Making the key for contact requests</summary>

This makes a key and stores it in Cloudflare Pages without showing it. Production and Preview get the same key, because both read the same portfolios. Then redeploy.

```bash
KEY=$(node private/tools/new-contact-requests-key.mjs)
printf %s "$KEY" | npx wrangler pages secret put CONTACT_REQUESTS_KEY --project-name mz-portfolio
printf %s "$KEY" | npx wrangler pages secret put CONTACT_REQUESTS_KEY --project-name mz-portfolio --env preview
unset KEY
```

Keep it afterwards: with a new key, everyone who takes requests has to switch them on again.

</details>

## Test

```bash
node --test                         # unit tests and static checks
node private/tools/check.mjs        # static checks only
node private/tools/check.mjs --fix  # after adding, removing or renaming a script or stylesheet
npx --yes eslint@9                  # lint
```

CI runs the tests and the linter on every push and pull request. There is no build and no formatter.

## Structure

The layout follows [TwOP Architecture](https://github.com/hamuda8/TwOP-Architecture): what visitors download is kept apart from everything else.

```
public/       The website. Every file in it is online
├── index.html, sw.js, manifest.json
├── _worker.js, _headers, _routes.json   For Cloudflare Pages, not served
├── markup/   Other pages: error, the sandbox for HTML demos
├── scripts/  The app (edit/ is the editor, loaded only when needed)
├── styles/   style.css holds the color tokens and imports the rest
└── assets/   Images: the logo, app icons, theme previews, and the pictures above
private/      The backend, and what only developers need. Never served
├── app.js    Backend entry point: which route answers a request
├── routes/   GitHub sign-in, embed lookups, contact requests, and every page
├── services/ What the routes do: GitHub, other sites, push, link previews and RSS
├── helpers/  What the routes share
├── tools/    Dev server and static checks
├── tests/    Unit tests
└── experimental/  Earlier AI experiments, not used
```

- **[AGENTS.md](AGENTS.md):** architecture, conventions, and how data is saved. **Read its data rules before changing anything that reads or writes a portfolio:** the files belong to the people using the site.
- **[DESIGN.md](DESIGN.md):** colors, components and interface rules.

## Deploy

Cloudflare Pages builds from Git, with its settings in `wrangler.toml`. No build command is needed.

| Branch | Site |
|---|---|
| `release/staging` (default) | <https://release-staging.mz-portfolio.pages.dev> |
| `release/production` | <https://mz-portfolio.pages.dev> |

Work goes to `release/staging`, then to production through a pull request.

## Troubleshooting

- **An address like `/name/blog` gives a 404 on another server:** every path that isn't a file must return `public/index.html`. The dev server and Cloudflare Pages do this. The site must also sit at the domain root.
- **"Sign in with GitHub" says it isn't set up:** the two `GITHUB_` variables are missing, or you're on the dev server, which doesn't run the backend.
- **GitHub's limit is reached:** visitors who aren't signed in get 60 GitHub requests an hour. The site shows a saved copy or a countdown until it resets.
- **A check says the preload list or `sw.js` is out of date:** run `node private/tools/check.mjs --fix`.
- **Something fails silently:** add `?debug=1` to the address to see logs in the console.

## License

Personal portfolio engine. Feel free to fork, customize and deploy.
