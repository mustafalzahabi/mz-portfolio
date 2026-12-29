// Unsaved posts, kept on this device: one draft for each post, and one for a new post,
// so writing in one never replaces what you left in another.

export const POST_DRAFTS_KEY = "mz-editor-post-drafts";
export const OLD_POST_DRAFT_KEY = "mz-editor-post-draft"; // before: a single draft, whatever the post. Still read.
const NEW = "new";

/** @param {{get: (key: string) => any, set: (key: string, value: any) => boolean, remove: (key: string) => void}} store */
export function postDrafts(store) {
  // Read every time: another tab may have written since
  const all = () => {
    const old = store.get(OLD_POST_DRAFT_KEY);
    return { ...(old ? { [old.gistId || NEW]: old } : {}), ...store.get(POST_DRAFTS_KEY) };
  };
  const write = (drafts) => {
    const kept = Object.keys(drafts).length ? store.set(POST_DRAFTS_KEY, drafts) : (store.remove(POST_DRAFTS_KEY), true);
    if (kept) store.remove(OLD_POST_DRAFT_KEY);
    return kept;
  };
  return {
    get: (id) => all()[id || NEW] || null,
    /** False when the browser couldn't keep it (storage full or blocked). */
    set: (id, draft) => write({ ...all(), [id || NEW]: draft }),
    remove(id) {
      const { [id || NEW]: gone, ...rest } = all();
      if (gone) write(rest);
    },
  };
}
