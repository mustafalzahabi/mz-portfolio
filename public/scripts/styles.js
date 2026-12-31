// ============================================================================
// STYLES LOADED WHEN NEEDED — style.css has what every visitor sees. The
// editor's own styles are as large as all of those together, so they come with
// the editor (editing.js), the resume window and Account settings.
// ============================================================================

const loading = new Map();

/** Adds a stylesheet once; resolves when it applies (or couldn't load: the page still works). */
function loadStyles(path) {
  if (!loading.has(path)) {
    loading.set(path, new Promise((done) => {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = new URL(path, import.meta.url).href;
      link.onload = done;
      link.onerror = () => {
        loading.delete(path); // tried again next time
        link.remove();
        done();
      };
      document.head.append(link);
    }));
  }
  return loading.get(path);
}

export const editorStyles = () => loadStyles("../styles/edit.css?v=79");
export const aiStyles = () => loadStyles("../styles/ai.css?v=3");
