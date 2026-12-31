// ============================================================================
// FILE NAMES — every file this app keeps in someone's GitHub or Google Drive.
// AGENTS.md (Data rules) has the whole map: read it before adding, renaming or moving
// anything here. Nothing else in the code may invent a file name.
//
// PUBLIC, together in one place (the resume gist, or the Drive folder
// "mz-portfolio"):
//   resume.json                 the JSON Resume; its name belongs to
//                               jsonresume.org and must not change
//   portfolio-photo.txt / …     uploaded images (images.js, IMAGE_FILES)
//   portfolio-tab-<name>.txt    the text of a custom tab
// Blog posts are <slug>.md: one gist each, or in the same Drive folder. That is
// why a tab is .txt even when it holds Markdown: any .md there is a blog post.
//
// PRIVATE, together in one secret gist, or Drive's hidden app folder:
//   portfolio-private-*.json
// ============================================================================

/** The text of a custom tab, beside resume.json. */
export const TAB_FILE = /^portfolio-tab-[a-z0-9-]+\.txt$/;
export const tabFileName = (slug) => `portfolio-tab-${slug}.txt`;

export const DRAFT_FILE = "portfolio-private-draft.json";
export const ACCOUNT_FILE = "portfolio-private-account.json";
export const FOLLOWS_FILE = "portfolio-private-follows.json";
/** Contact details that are "on request" (contact.js): { updatedAt, values }. */
export const CONTACT_FILE = "portfolio-private-contact.json";

/** What earlier versions called them, each in a gist of its own. Still read; replaced on the next save. */
export const OLD_NAMES = {
  [DRAFT_FILE]: "mz-portfolio-draft.json",
  [ACCOUNT_FILE]: "mz-portfolio-account.json",
  [FOLLOWS_FILE]: "mz-follows.json",
};
export const PRIVATE_FILES = [...Object.keys(OLD_NAMES), CONTACT_FILE];

/** Tells the app that a file in someone's GitHub or Drive is being saved, or just was. */
export const announceWrite = () => globalThis.dispatchEvent?.(new Event("mz-write"));
