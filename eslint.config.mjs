// ============================================================================
// LINT RULES — run by CI: `npx --yes eslint@9`. Only what is almost always a
// real mistake (a name that was never imported, dead code), no style rules.
// Nothing to install: the project itself has no dependencies.
// ============================================================================

const names = (list) => Object.fromEntries(list.trim().split(/\s+/).map((n) => [n, "readonly"]));

export default [
  { ignores: ["private/experimental/**", "public/lab/**", ".wrangler/**"] },
  {
    files: ["**/*.js", "**/*.mjs"],
    linterOptions: { reportUnusedDisableDirectives: true },
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: names(`
        window self document location history navigator screen console process Buffer performance crypto CSS
        localStorage sessionStorage indexedDB caches crossOriginIsolated fetch URL URLSearchParams Request Response Headers
        FormData Blob File FileReader AbortController AbortSignal TextEncoder TextDecoder atob btoa structuredClone
        setTimeout clearTimeout setInterval clearInterval queueMicrotask requestAnimationFrame cancelAnimationFrame requestIdleCallback
        addEventListener removeEventListener dispatchEvent matchMedia getComputedStyle getSelection open
        scrollTo scrollBy scrollX scrollY innerWidth innerHeight devicePixelRatio visualViewport
        Event CustomEvent MouseEvent KeyboardEvent InputEvent PopStateEvent ClipboardItem DataTransfer Notification
        Node NodeFilter Element HTMLElement DocumentFragment Range Image DOMParser XMLSerializer Highlight HTMLRewriter
        IntersectionObserver ResizeObserver MutationObserver createImageBitmap OffscreenCanvas
      `),
    },
    rules: {
      "no-undef": "error",
      "no-unused-vars": ["error", { args: "none", caughtErrors: "none", ignoreRestSiblings: true }],
      "no-unreachable": "error",
      "no-dupe-keys": "error",
      "no-dupe-else-if": "error",
      "no-self-assign": "error",
      "no-const-assign": "error",
      "no-func-assign": "error",
      "no-redeclare": "error",
      "no-cond-assign": "error",
      "no-unsafe-finally": "error",
      "no-loss-of-precision": "error",
      "no-var": "error",
      eqeqeq: ["error", "always", { null: "ignore" }],
      "prefer-const": ["error", { destructuring: "all" }],
    },
  },
];
