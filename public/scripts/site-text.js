// ============================================================================
// WHAT THE SITE SAYS ABOUT ITSELF — titles, descriptions and the home page's
// text. Shared by the pages and by the server, which gives the same words to
// search engines (private/services/site-meta.js). Pure: no DOM, no imports.
//
// Titles start with what people search for, and stay under 65 characters; a
// description under 160. Search results cut off the rest.
// ============================================================================

export const SITE_NAME = "mz-portfolio";

export const PAGES = {
  "/": {
    title: `Free portfolio builder from your GitHub or resume — ${SITE_NAME}`,
    description: "Make a free portfolio website with projects, a blog and a printable resume. Edit it on the page and publish it: no code, no build, no hosting.",
  },
  "/docs": {
    title: `Docs: make and customize your portfolio — ${SITE_NAME}`,
    description: "How to make a portfolio website from GitHub, Google Drive or a JSON Resume, and every setting: sections, colors, tabs, blog, resume themes and printing.",
  },
};

export const HOME = {
  title: ["Your work, ", "as a living portfolio."],
  lead: "A free portfolio website with projects, a blog and a printable resume. Edit it right on the page and keep it on your own GitHub.",
  featuresTitle: "Everything a portfolio needs. Nothing to maintain.",
  featuresText: "Free and open source. No lock-in: your content stays on your own GitHub or Google Drive.",
  features: [
    { icon: "pencil", title: "Edit right on the page", text: "Click any text and type. Add, move and drop things right where they go. Undo, drafts and one-click publish.", size: "wide" },
    { icon: "phoneDevice", title: "Mobile first", text: "Made for phones, great on desktop, works offline." },
    { icon: "merge", title: "Projects, merged", text: "Your projects meet your GitHub repos: READMEs, languages and images." },
    { icon: "palette", title: "Your colors", text: "A few colors in, a full theme out, dark mode included." },
    { icon: "doc", title: "A printable resume", text: "The same content as a clean resume, in nine print-ready themes." },
    { icon: "blog", title: "A blog, built in", text: "Write posts in Markdown. Each one is a gist you own." },
    { icon: "zap", title: "Nothing to maintain", text: "No build, no deploy, no hosting. Publish and it's live.", size: "wide" },
  ],
  stepsTitle: "Live in three steps.",
  steps: [
    ["Start", "Sign in with GitHub, or try it first without an account. Even a name alone looks good."],
    ["Fill it in", "Add projects, experience and posts right on the page, from your phone if you like."],
    ["Share", "Publish and your portfolio lives at a short link with your username."],
  ],
};
